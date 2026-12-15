//! Veasna Lite Inspect: a test build that an AI coding agent on the same computer can drive.
//!
//! Built only with `--features inspect` (`scripts/mac-inspect-install.sh`), never by CI's
//! release workflow. It runs as its own app ("Veasna Lite Inspect", `im.veasna.lite.inspect`)
//! with its own data folder, so it is a separate device and never touches the normal app.
//!
//! It answers the Model Context Protocol (JSON-RPC over HTTP POST, no streaming) on
//! `127.0.0.1:47751/mcp` (another free port if that one is taken). Every request needs the bearer
//! token written to `<data>/inspect.json` (only this user can read it); requests that carry an
//! `Origin` header come from a web page and are refused.
//!
//! Tools: `status`, `key_store` (keychain or file, see `vault::set_key_store`), `commands` and
//! `invoke` (one of the app's own commands, run in the window just as the UI runs it). Commands
//! that show or replace the 24 words or keys are refused, and answer fields that look secret are
//! blanked.

use std::collections::HashMap;
use std::io::{BufRead, BufReader, Read, Write};
use std::net::{TcpListener, TcpStream};
use std::path::{Path, PathBuf};
use std::sync::mpsc;
use std::sync::{Mutex, OnceLock};
use std::time::Duration;

use rand_core::{OsRng, RngCore};
use serde_json::{Value, json};
use tauri::{AppHandle, Manager};

const PORT: u16 = 47_751;
const ANSWER_WAIT: Duration = Duration::from_secs(30);
const MAX_BODY: usize = 1 << 20;

/// Parts of a command name that are never run from here: they show, take or replace secrets.
const REFUSED: &[&str] = &["words", "phrase", "restore", "key", "secret", "backup"];
/// Field names whose values are blanked in every answer.
const BLANKED: &[&str] = &["words", "phrase", "secret", "private", "seed", "token", "key"];

struct Server {
    app: AppHandle,
    data: PathBuf,
    token: String,
    url: String,
    waiting: Mutex<HashMap<u64, mpsc::Sender<Result<Value, String>>>>,
    next: Mutex<u64>,
}

static SERVER: OnceLock<Server> = OnceLock::new();

/// Starts the server. Problems are printed, never fatal: the app works without it.
pub fn start(app: &AppHandle, data: &Path) {
    let info_path = data.join("inspect.json");
    let old: Value =
        std::fs::read(&info_path).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or(Value::Null);
    let token = old["token"].as_str().filter(|t| t.len() >= 32).map(str::to_string).unwrap_or_else(|| {
        let mut b = [0u8; 24];
        OsRng.fill_bytes(&mut b);
        hex::encode(b)
    });
    let listener =
        match TcpListener::bind(("127.0.0.1", PORT)).or_else(|_| TcpListener::bind(("127.0.0.1", 0))) {
            Ok(l) => l,
            Err(e) => {
                eprintln!("inspect: no port: {e}");
                return;
            }
        };
    let port = listener.local_addr().map(|a| a.port()).unwrap_or(PORT);
    let url = format!("http://127.0.0.1:{port}/mcp");
    let info = json!({
        "url": url,
        "token": token,
        "pid": std::process::id(),
        "claude": format!("claude mcp add --transport http veasna-inspect {url} --header \"Authorization: Bearer {token}\""),
    });
    if let Err(e) = save_private(&info_path, info.to_string().as_bytes()) {
        eprintln!("inspect: could not write {}: {e}", info_path.display());
        return;
    }
    let _ = SERVER.set(Server {
        app: app.clone(),
        data: data.to_path_buf(),
        token,
        url,
        waiting: Mutex::new(HashMap::new()),
        next: Mutex::new(1),
    });
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_title("Veasna Lite Inspect");
    }
    std::thread::spawn(move || {
        for conn in listener.incoming().flatten() {
            std::thread::spawn(move || {
                let _ = handle(conn);
            });
        }
    });
}

/// The window's answer to a command `invoke` ran there.
pub fn answer(id: u64, ok: bool, value: Value) {
    if let Some(s) = SERVER.get()
        && let Some(tx) = s.waiting.lock().unwrap_or_else(|p| p.into_inner()).remove(&id)
    {
        let _ = tx.send(if ok {
            Ok(value)
        } else {
            Err(value.as_str().map_or_else(|| value.to_string(), str::to_string))
        });
    }
}

fn save_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let tmp = path.with_extension("tmp");
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create(true).truncate(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    o.open(&tmp)?.write_all(bytes)?;
    std::fs::rename(tmp, path)
}

// ------------------------------------------------------------------------------- HTTP

fn handle(conn: TcpStream) -> std::io::Result<()> {
    conn.set_read_timeout(Some(Duration::from_secs(30)))?;
    let mut out = conn.try_clone()?;
    let mut r = BufReader::new(conn);
    let mut first = String::new();
    r.read_line(&mut first)?;
    let (mut length, mut auth, mut origin) = (0usize, String::new(), false);
    loop {
        let mut line = String::new();
        if r.read_line(&mut line)? == 0 || line.trim().is_empty() {
            break;
        }
        if let Some((name, value)) = line.split_once(':') {
            let value = value.trim();
            match name.trim().to_ascii_lowercase().as_str() {
                "content-length" => length = value.parse().unwrap_or(0),
                "authorization" => auth = value.to_string(),
                "origin" => origin = true,
                _ => {}
            }
        }
    }
    let Some(s) = SERVER.get() else { return reply(&mut out, 503, &json!({ "error": "not ready" })) };
    if origin {
        return reply(&mut out, 403, &json!({ "error": "web pages may not call this" }));
    }
    if auth.strip_prefix("Bearer ") != Some(s.token.as_str()) {
        return reply(&mut out, 401, &json!({ "error": "the token is in inspect.json" }));
    }
    let mut parts = first.split_whitespace();
    if parts.next() != Some("POST") || parts.next() != Some("/mcp") {
        return reply(&mut out, 405, &json!({ "error": "POST /mcp only" }));
    }
    if length > MAX_BODY {
        return reply(&mut out, 413, &json!({ "error": "too big" }));
    }
    let mut body = vec![0u8; length];
    r.read_exact(&mut body)?;
    let Ok(msg) = serde_json::from_slice::<Value>(&body) else {
        return reply(&mut out, 400, &json!({ "error": "not JSON" }));
    };
    match rpc(s, &msg) {
        Some(v) => reply(&mut out, 200, &v),
        None => {
            out.write_all(b"HTTP/1.1 202 Accepted\r\nContent-Length: 0\r\nConnection: close\r\n\r\n")?;
            out.flush()
        }
    }
}

fn reply(out: &mut TcpStream, code: u16, v: &Value) -> std::io::Result<()> {
    let body = v.to_string();
    write!(
        out,
        "HTTP/1.1 {code} OK\r\nContent-Type: application/json\r\nContent-Length: {}\r\nConnection: close\r\n\r\n{body}",
        body.len()
    )?;
    out.flush()
}

// ------------------------------------------------------------------------------- MCP

/// One JSON-RPC message; None for a notification (no answer).
fn rpc(s: &Server, msg: &Value) -> Option<Value> {
    let id = msg.get("id")?.clone();
    let result = match msg["method"].as_str().unwrap_or("") {
        "initialize" => Ok(json!({
            "protocolVersion": msg["params"]["protocolVersion"].as_str().unwrap_or("2025-06-18"),
            "capabilities": { "tools": {} },
            "serverInfo": { "name": "veasna-inspect", "version": env!("CARGO_PKG_VERSION") },
            "instructions": "Veasna Lite Inspect. Start with status; key_store says where the database key lives; commands lists what invoke can run.",
        })),
        "ping" => Ok(json!({})),
        "tools/list" => Ok(json!({ "tools": tool_list() })),
        "tools/call" => {
            let p = &msg["params"];
            let content = |text: String, error: bool| json!({ "content": [{ "type": "text", "text": text }], "isError": error });
            Ok(match tool(s, p["name"].as_str().unwrap_or(""), &p["arguments"]) {
                Ok(v) => content(serde_json::to_string_pretty(&v).unwrap_or_default(), false),
                Err(e) => content(e, true),
            })
        }
        other => Err(json!({ "code": -32601, "message": format!("unknown method {other}") })),
    };
    Some(match result {
        Ok(r) => json!({ "jsonrpc": "2.0", "id": id, "result": r }),
        Err(e) => json!({ "jsonrpc": "2.0", "id": id, "error": e }),
    })
}

fn tool_list() -> Value {
    let schema = |props: Value, required: &[&str]| json!({ "type": "object", "properties": props, "required": required });
    json!([
        { "name": "status", "description": "Version, data folder, whether an account is open, and where the database key lives.",
          "inputSchema": schema(json!({}), &[]) },
        { "name": "key_store", "description": "Where this build keeps the database key: the keychain (asks to Allow after every rebuild) or a file only this user can read in its own data folder (never asks). action: get (default), file, keychain. Switching moves the key (saved and read back before the old copy goes), so the account and chats stay; the switch itself may show the keychain prompt once. The key is never shown.",
          "inputSchema": schema(json!({ "action": { "type": "string", "enum": ["get", "file", "keychain"] } }), &[]) },
        { "name": "commands", "description": "The app's own commands (the ones the UI calls) and which ones are refused here.",
          "inputSchema": schema(json!({ "filter": { "type": "string" } }), &[]) },
        { "name": "invoke", "description": "Run one of the app's commands in its window with JSON arguments (camelCase, as the UI passes them) and return the answer.",
          "inputSchema": schema(json!({ "command": { "type": "string" }, "args": { "type": "object" } }), &["command"]) },
    ])
}

fn tool(s: &Server, name: &str, a: &Value) -> Result<Value, String> {
    match name {
        "status" => {
            let open = tauri::async_runtime::block_on(async {
                s.app.state::<crate::App>().node.lock().await.is_some()
            });
            Ok(json!({
                "app": "Veasna Lite Inspect",
                "version": s.app.package_info().version.to_string(),
                "url": s.url,
                "data": s.data,
                "account": s.data.join("account.db").exists(),
                "open": open,
                "key_store": crate::vault::key_store(&s.data)["store"],
            }))
        }
        "key_store" => {
            match a["action"].as_str().unwrap_or("get") {
                "get" => {}
                act @ ("file" | "keychain") => {
                    let done = crate::vault::set_key_store(&s.data, act == "file")?;
                    eprintln!("inspect: key store {done}");
                }
                other => return Err(format!("unknown action {other}: get, file or keychain")),
            }
            Ok(crate::vault::key_store(&s.data))
        }
        "commands" => {
            let f = a["filter"].as_str().unwrap_or("");
            Ok(Value::Array(
                commands()
                    .into_iter()
                    .filter(|c| c.contains(f))
                    .map(|c| json!({ "name": c, "refused": refused(&c) }))
                    .collect(),
            ))
        }
        "invoke" => {
            let cmd = a["command"].as_str().ok_or("command is missing")?;
            if !commands().iter().any(|c| c == cmd) {
                return Err(format!("no command {cmd} (see commands)"));
            }
            if refused(cmd) {
                return Err(format!("{cmd} handles secrets and is never run from here"));
            }
            run_in_window(s, cmd, a.get("args").cloned().unwrap_or_else(|| json!({}))).map(blank)
        }
        other => Err(format!("no tool {other}")),
    }
}

fn refused(cmd: &str) -> bool {
    cmd.starts_with("inspect_") || REFUSED.iter().any(|w| cmd.contains(w))
}

/// The command names in `generate_handler!`, read from the source when this was built.
fn commands() -> Vec<String> {
    let src = include_str!("lib.rs");
    let Some(start) = src.find("generate_handler![") else { return Vec::new() };
    let rest = &src[start + "generate_handler![".len()..];
    let list = &rest[..rest.find(']').unwrap_or(rest.len())];
    list.split(',')
        .map(|c| c.trim().rsplit("::").next().unwrap_or("").to_string())
        .filter(|c| !c.is_empty())
        .collect()
}

/// Blanks fields whose names look secret, at any depth.
fn blank(v: Value) -> Value {
    match v {
        Value::Object(m) => Value::Object(
            m.into_iter()
                .map(|(k, v)| {
                    let lower = k.to_ascii_lowercase();
                    if BLANKED.iter().any(|w| lower.contains(w)) && !v.is_boolean() {
                        (k, json!("[hidden]"))
                    } else {
                        (k, blank(v))
                    }
                })
                .collect(),
        ),
        Value::Array(a) => Value::Array(a.into_iter().map(blank).collect()),
        other => other,
    }
}

fn run_in_window(s: &Server, cmd: &str, args: Value) -> Result<Value, String> {
    let w = s.app.get_webview_window("main").ok_or("the window is not open")?;
    let id = {
        let mut n = s.next.lock().unwrap_or_else(|p| p.into_inner());
        *n += 1;
        *n
    };
    let (tx, rx) = mpsc::channel();
    s.waiting.lock().unwrap_or_else(|p| p.into_inner()).insert(id, tx);
    let js = format!(
        "(async () => {{ const i = window.__TAURI_INTERNALS__; \
         try {{ const v = await i.invoke({cmd}, {args}); await i.invoke('inspect_answer', {{ id: {id}, ok: true, value: v ?? null }}); }} \
         catch (e) {{ await i.invoke('inspect_answer', {{ id: {id}, ok: false, value: String(e) }}); }} }})()",
        cmd = json!(cmd),
    );
    if let Err(e) = w.eval(&js) {
        s.waiting.lock().unwrap_or_else(|p| p.into_inner()).remove(&id);
        return Err(format!("could not run it in the window: {e}"));
    }
    let got = rx.recv_timeout(ANSWER_WAIT);
    s.waiting.lock().unwrap_or_else(|p| p.into_inner()).remove(&id);
    got.map_err(|_| format!("no answer within {} s", ANSWER_WAIT.as_secs()))?
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_command_list_is_read_and_secrets_are_refused() {
        let c = commands();
        assert!(c.iter().any(|c| c == "status"));
        assert!(c.iter().any(|c| c == "send_text"));
        assert!(c.iter().any(|c| c == "drop_send"), "module paths are dropped");
        assert!(refused("account_words"));
        assert!(refused("restore_account"));
        assert!(refused("inspect_answer"));
        assert!(!refused("send_text"));
    }

    #[test]
    fn secret_looking_fields_are_blanked() {
        let v =
            blank(json!({ "name": "A", "inner": [{ "words": ["a"], "privateKey": "x", "backedUp": true }] }));
        assert_eq!(
            v,
            json!({ "name": "A", "inner": [{ "words": "[hidden]", "privateKey": "[hidden]", "backedUp": true }] })
        );
    }
}
