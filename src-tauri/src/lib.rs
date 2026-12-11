//! Veasna Lite for desktops: Tauri commands over `veasna-core`. The window holds no keys and no
//! protocol logic: it asks these commands and renders what they return (AGENTS.md rule 1).

mod settings;
mod vault;
mod words;

use serde::Serialize;
use settings::Settings;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;
use veasna_core::net::{NetConfig, Node};
use veasna_core::{Contact, ContactState, Core, Event, Message, Store};

/// What a command failed with, in plain words for the window.
type Res<T> = Result<T, String>;

fn now() -> i64 {
    std::time::SystemTime::now()
        .duration_since(std::time::UNIX_EPOCH)
        .map(|d| d.as_millis() as i64)
        .unwrap_or(0)
}

/// Turns an engine error into words a person can act on (AGENTS.md rule 4).
fn plain(e: veasna_core::Error) -> String {
    use veasna_core::Error as E;
    match e {
        E::NotAContact => "You can write to this person once they accept your request.".into(),
        E::Blocked => "You blocked this person.".into(),
        E::Invalid(what) if what.contains("empty") => "Write something first.".into(),
        E::Invalid(what) if what.contains("large") || what.contains("long") => {
            "That is too big to send. Files can be up to 64 MB.".into()
        }
        E::Invalid(what) if what.contains("link") || what.contains("card") => {
            "That doesn't look like a Veasna contact link. Ask for a new one.".into()
        }
        E::Protocol(_) => "That link or message could not be read. Ask for a new link.".into(),
        E::Store(_) => {
            "Could not read or write your messages on this computer. Check that the disk has space.".into()
        }
        E::NoAccount => "There is no account on this computer yet.".into(),
        E::AccountExists => "There is already an account on this computer.".into(),
        other => format!("Something went wrong: {other}."),
    }
}

fn root_of(hex_str: &str) -> Res<[u8; 32]> {
    let mut r = [0u8; 32];
    hex::decode_to_slice(hex_str, &mut r).map_err(|_| "Unknown contact.".to_string())?;
    Ok(r)
}

/// The app's state: its folder and, once an account is open, the running device.
pub struct App {
    data: PathBuf,
    node: Mutex<Option<Arc<Node>>>,
    key_home: std::sync::Mutex<Option<vault::KeyHome>>,
}

impl App {
    fn db(&self) -> PathBuf {
        self.data.join("account.db")
    }

    async fn node(&self) -> Res<Arc<Node>> {
        self.node.lock().await.clone().ok_or_else(|| "Your account is not open yet.".to_string())
    }
}

fn net_config(data: &Path) -> Res<NetConfig> {
    let s = Settings::load(data);
    let mut relays = Vec::new();
    for r in &s.relays {
        relays
            .push(r.parse().map_err(|_| format!("The relay address {r} is not valid. Fix it in Settings."))?);
    }
    Ok(NetConfig {
        relays,
        bind: None,
        app: format!("veasna-desktop/{}", env!("CARGO_PKG_VERSION")),
        beacon: s.lan,
        mailboxes: s.mailbox_addrs(),
        device_name: format!("Veasna Lite on {}", settings::os_name()),
    })
}

/// Starts the device for an open account and forwards its events to the window.
async fn start(app: &AppHandle, state: &App, core: Core) -> Res<()> {
    let node = Node::start(core, net_config(&state.data)?).await.map_err(|e| {
        format!("Could not start the network: {e}. Another copy of Veasna Lite may be running.")
    })?;
    let mut rx = node.subscribe();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(ev) => {
                    if let Some(ui) = UiEvent::of(ev) {
                        let _ = handle.emit("core", ui);
                    }
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {
                    let _ =
                        handle.emit("core", UiEvent { kind: "refresh", contact_hex: String::new(), id: 0 });
                }
                Err(_) => break,
            }
        }
    });
    *state.node.lock().await = Some(node);
    Ok(())
}

/// One change for the window: it reloads what it shows for that contact.
#[derive(Clone, Debug, Serialize)]
struct UiEvent {
    /// `request`, `accepted`, `message`, `updated`, `file` or `refresh`.
    kind: &'static str,
    contact_hex: String,
    /// The message id, for `message` and `file`.
    id: i64,
}

impl UiEvent {
    fn of(ev: Event) -> Option<Self> {
        let (kind, contact_hex, id) = match ev {
            Event::ContactRequest { root_hex, .. } => ("request", root_hex, 0),
            Event::ContactAccepted { root_hex } => ("accepted", root_hex, 0),
            Event::MessageAdded { contact_hex, message_id } => ("message", contact_hex, message_id),
            Event::MessageUpdated { contact_hex, .. } => ("updated", contact_hex, 0),
            Event::FileReady { contact_hex, message_id } => ("file", contact_hex, message_id),
            Event::Duplicate | Event::Ignored => return None,
        };
        Some(Self { kind, contact_hex, id })
    }
}

// ---------------------------------------------------------------------------------------------
// Account

#[derive(Serialize)]
struct Status {
    /// An account exists on this computer.
    account: bool,
    /// It is open and the device is running.
    open: bool,
    name: String,
    fingerprint: String,
    /// The 24 words were shown and checked.
    backed_up: bool,
    /// `keychain` or `file`.
    key_home: Option<vault::KeyHome>,
}

#[tauri::command]
async fn status(state: State<'_, App>) -> Res<Status> {
    let account = state.db().exists();
    let backed_up = Settings::load(&state.data).backed_up;
    let key_home = *state.key_home.lock().unwrap_or_else(|p| p.into_inner());
    Ok(match state.node.lock().await.as_ref() {
        Some(n) => {
            let c = n.core();
            Status {
                account,
                open: true,
                name: c.name().to_string(),
                fingerprint: c.fingerprint(),
                backed_up,
                key_home,
            }
        }
        None => Status {
            account,
            open: false,
            name: String::new(),
            fingerprint: String::new(),
            backed_up,
            key_home,
        },
    })
}

/// Opens the account on this computer.
#[tauri::command]
async fn open_account(app: AppHandle, state: State<'_, App>) -> Res<()> {
    if state.node.lock().await.is_some() {
        return Ok(());
    }
    let (key, home) = vault::load(&state.data)?;
    let store = Store::open(&state.db().to_string_lossy(), &key).map_err(|_| {
        "Could not open your account: its key does not fit. Restore it from your 24 words.".to_string()
    })?;
    let core = Core::load(store).map_err(plain)?;
    *state.key_home.lock().unwrap_or_else(|p| p.into_inner()) = Some(home);
    start(&app, &state, core).await
}

fn check_name(name: &str) -> Res<String> {
    let name = name.trim();
    if name.is_empty() {
        return Err("Type the name your contacts will see.".into());
    }
    if name.chars().count() > 64 {
        return Err("Use a shorter name (64 letters at most).".into());
    }
    Ok(name.to_string())
}

fn new_store(state: &App) -> Res<Store> {
    if state.db().exists() {
        return Err("There is already an account on this computer.".into());
    }
    let (key, home) = vault::create(&state.data)?;
    *state.key_home.lock().unwrap_or_else(|p| p.into_inner()) = Some(home);
    Store::open(&state.db().to_string_lossy(), &key).map_err(plain)
}

/// Creates an account. Returns its 24 words, for the backup screen only.
#[tauri::command]
async fn create_account(app: AppHandle, state: State<'_, App>, name: String) -> Res<Vec<String>> {
    let name = check_name(&name)?;
    let core = Core::create(new_store(&state)?, &name, now()).map_err(plain)?;
    let words = words::split(&core.phrase());
    let mut s = Settings::load(&state.data);
    s.backed_up = false;
    s.save(&state.data)?;
    start(&app, &state, core).await?;
    Ok(words)
}

/// Restores an account from its 24 words.
#[tauri::command]
async fn restore_account(app: AppHandle, state: State<'_, App>, name: String, phrase: String) -> Res<()> {
    let name = check_name(&name)?;
    let phrase = zeroize::Zeroizing::new(words::normalise(&phrase));
    if phrase.split(' ').count() != 24 {
        return Err("Type all 24 words, in order.".into());
    }
    let store = new_store(&state)?;
    let core = match Core::restore(store, &phrase, &name, now()) {
        Ok(c) => c,
        Err(e) => {
            let _ = std::fs::remove_file(state.db());
            vault::forget(&state.data);
            return Err(match e {
                veasna_core::Error::Protocol(_) => {
                    "Those words don't make a valid backup. Check each word and its order.".to_string()
                }
                other => plain(other),
            });
        }
    };
    let mut s = Settings::load(&state.data);
    s.backed_up = true;
    s.save(&state.data)?;
    start(&app, &state, core).await
}

/// The 24 words again (Settings → Back up), shown behind a warning.
#[tauri::command]
async fn account_words(state: State<'_, App>) -> Res<Vec<String>> {
    Ok(words::split(&state.node().await?.core().phrase()))
}

/// The person checked their words.
#[tauri::command]
async fn confirm_backup(state: State<'_, App>) -> Res<()> {
    let mut s = Settings::load(&state.data);
    s.backed_up = true;
    s.save(&state.data)
}

// ---------------------------------------------------------------------------------------------
// Contacts

#[derive(Serialize)]
struct ContactView {
    #[serde(flatten)]
    contact: Contact,
    last: Option<Message>,
}

#[tauri::command]
async fn contacts(state: State<'_, App>) -> Res<Vec<ContactView>> {
    let node = state.node().await?;
    let c = node.core();
    let mut out = Vec::new();
    for contact in c.contacts().map_err(plain)? {
        let last = if contact.state == ContactState::Approved {
            c.messages(&root_of(&contact.root_hex)?, 1).map_err(plain)?.pop()
        } else {
            None
        };
        out.push(ContactView { contact, last });
    }
    Ok(out)
}

/// My contact link, to share.
#[tauri::command]
async fn my_link(state: State<'_, App>) -> Res<String> {
    let node = state.node().await?;
    let relay = node.addr().addrs.iter().find_map(|a| match a {
        iroh::TransportAddr::Relay(u) => Some(u.to_string()),
        _ => None,
    });
    let link = node.core().card_link(relay.as_deref().unwrap_or(""), &[], now()).map_err(plain)?;
    Ok(link)
}

#[tauri::command]
async fn add_contact(state: State<'_, App>, link: String, note: String) -> Res<String> {
    let node = state.node().await?;
    let link = link.trim();
    if link.is_empty() {
        return Err("Paste the link your contact sent you.".into());
    }
    let root = node.core().add_contact(link, note.trim(), now()).map_err(plain)?;
    node.kick();
    Ok(hex::encode(root))
}

#[tauri::command]
async fn accept_contact(state: State<'_, App>, root_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.core().accept_contact(&root_of(&root_hex)?, now()).map_err(plain)?;
    node.kick();
    Ok(())
}

#[tauri::command]
async fn block_contact(state: State<'_, App>, root_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.core().block(&root_of(&root_hex)?, now()).map_err(plain)?;
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Messages

#[tauri::command]
async fn messages(state: State<'_, App>, root_hex: String, limit: usize) -> Res<Vec<Message>> {
    let node = state.node().await?;
    let m = node.core().messages(&root_of(&root_hex)?, limit.clamp(1, 2000)).map_err(plain)?;
    Ok(m)
}

#[tauri::command]
async fn send_text(
    state: State<'_, App>,
    root_hex: String,
    text: String,
    reply_to: Option<i64>,
) -> Res<Message> {
    let node = state.node().await?;
    let m = node.core().send_text(&root_of(&root_hex)?, &text, reply_to, now()).map_err(plain)?;
    node.kick();
    Ok(m)
}

#[tauri::command]
async fn edit_text(state: State<'_, App>, root_hex: String, env_id: String, text: String) -> Res<()> {
    if text.trim().is_empty() {
        return Err("Write something first.".into());
    }
    let node = state.node().await?;
    node.core().edit_text(&root_of(&root_hex)?, &env_id, &text, now()).map_err(plain)?;
    node.kick();
    Ok(())
}

#[tauri::command]
async fn delete_message(state: State<'_, App>, root_hex: String, env_id: String) -> Res<()> {
    let node = state.node().await?;
    node.core().delete_message(&root_of(&root_hex)?, &env_id, now()).map_err(plain)?;
    node.kick();
    Ok(())
}

#[tauri::command]
async fn react(state: State<'_, App>, root_hex: String, env_id: String, emoji: String) -> Res<()> {
    let node = state.node().await?;
    node.core().react(&root_of(&root_hex)?, &env_id, &emoji, now()).map_err(plain)?;
    node.kick();
    Ok(())
}

/// Largest file Lite sends (PROTOCOL §5: one blob).
const MAX_FILE: u64 = 64 * 1024 * 1024;

/// Sends a file the person picked in the open dialog.
#[tauri::command]
async fn send_file(state: State<'_, App>, root_hex: String, path: String) -> Res<Message> {
    let path = PathBuf::from(path);
    let meta = std::fs::metadata(&path).map_err(|_| "That file can't be opened.".to_string())?;
    if !meta.is_file() {
        return Err("Pick a file, not a folder.".into());
    }
    if meta.len() > MAX_FILE {
        return Err("That file is bigger than 64 MB, the most Veasna Lite can send.".into());
    }
    let bytes =
        zeroize::Zeroizing::new(std::fs::read(&path).map_err(|_| "That file can't be read.".to_string())?);
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mime = mime_of(&name);
    let node = state.node().await?;
    let m = node.core().send_file(&root_of(&root_hex)?, &bytes, &name, mime, now()).map_err(plain)?;
    node.kick();
    Ok(m)
}

/// Saves a received (or sent) file where the person chose in the save dialog.
#[tauri::command]
async fn save_file(state: State<'_, App>, message_id: i64, path: String) -> Res<()> {
    let node = state.node().await?;
    let bytes =
        node.core().file_bytes(message_id).map_err(|_| "That file hasn't arrived yet.".to_string())?;
    std::fs::write(&path, &*bytes)
        .map_err(|_| "Could not save the file there. Pick another folder.".to_string())
}

/// A small, fixed list: the receiver only uses it to pick an icon or a preview.
fn mime_of(name: &str) -> &'static str {
    let ext = name.rsplit_once('.').map(|(_, e)| e.to_ascii_lowercase()).unwrap_or_default();
    match ext.as_str() {
        "jpg" | "jpeg" => "image/jpeg",
        "png" => "image/png",
        "gif" => "image/gif",
        "webp" => "image/webp",
        "heic" => "image/heic",
        "pdf" => "application/pdf",
        "txt" | "md" => "text/plain",
        "zip" => "application/zip",
        "mp3" => "audio/mpeg",
        "m4a" => "audio/mp4",
        "mp4" => "video/mp4",
        "mov" => "video/quicktime",
        _ => "application/octet-stream",
    }
}

/// A received picture, as a data URL for the chat (pictures up to 8 MB).
#[tauri::command]
async fn picture(state: State<'_, App>, message_id: i64) -> Res<Option<String>> {
    let node = state.node().await?;
    let c = node.core();
    let Some(m) = c.message(message_id).map_err(plain)? else {
        return Ok(None);
    };
    let Some(f) = m.file else { return Ok(None) };
    let shown = ["image/jpeg", "image/png", "image/gif", "image/webp"];
    if !f.available || f.size > 8 * 1024 * 1024 || !shown.contains(&f.mime_type.as_str()) {
        return Ok(None);
    }
    let bytes = c.file_bytes(message_id).map_err(plain)?;
    use base64::Engine;
    Ok(Some(format!(
        "data:{};base64,{}",
        f.mime_type,
        base64::engine::general_purpose::STANDARD.encode(&*bytes)
    )))
}

// ---------------------------------------------------------------------------------------------
// Settings

#[tauri::command]
async fn get_settings(state: State<'_, App>) -> Res<Settings> {
    Ok(Settings::load(&state.data))
}

/// Saves the network settings and restarts the device with them.
#[tauri::command]
async fn set_settings(app: AppHandle, state: State<'_, App>, settings: Settings) -> Res<()> {
    let mut s = Settings::load(&state.data);
    s.relays = settings.relays;
    s.mailboxes = settings.mailboxes;
    s.lan = settings.lan;
    s.check()?;
    s.save(&state.data)?;
    let old = state.node.lock().await.take();
    if let Some(node) = old {
        node.shutdown().await;
        drop(node);
        let (key, _) = vault::load(&state.data)?;
        let store = Store::open(&state.db().to_string_lossy(), &key).map_err(plain)?;
        start(&app, &state, Core::load(store).map_err(plain)?).await?;
    }
    Ok(())
}

pub fn run() {
    tracing_subscriber::fmt()
        .with_env_filter(
            tracing_subscriber::EnvFilter::try_from_default_env().unwrap_or_else(|_| "warn".into()),
        )
        .with_writer(std::io::stderr)
        .init();
    let result = tauri::Builder::default()
        .plugin(tauri_plugin_dialog::init())
        .setup(|app| {
            // VEASNA_DATA picks another folder (a second profile on one computer, tests).
            let data = match std::env::var_os("VEASNA_DATA") {
                Some(d) => PathBuf::from(d),
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&data)?;
            app.manage(App { data, node: Mutex::new(None), key_home: std::sync::Mutex::new(None) });
            Ok(())
        })
        .invoke_handler(tauri::generate_handler![
            status,
            open_account,
            create_account,
            restore_account,
            account_words,
            confirm_backup,
            contacts,
            my_link,
            add_contact,
            accept_contact,
            block_contact,
            messages,
            send_text,
            edit_text,
            delete_message,
            react,
            send_file,
            save_file,
            picture,
            get_settings,
            set_settings,
        ])
        .run(tauri::generate_context!());
    if let Err(e) = result {
        eprintln!("Veasna Lite could not start: {e}");
        std::process::exit(1);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn engine_errors_read_as_plain_words() {
        let words = plain(veasna_core::Error::NotAContact);
        assert!(words.contains("accept"));
        assert!(!plain(veasna_core::Error::Invalid("empty message")).contains("invalid"));
    }

    #[test]
    fn mime_types_come_from_a_short_list() {
        assert_eq!(mime_of("Photo.JPG"), "image/jpeg");
        assert_eq!(mime_of("noext"), "application/octet-stream");
        assert_eq!(mime_of("x.exe"), "application/octet-stream");
    }

    #[test]
    fn events_the_window_does_not_need_are_dropped() {
        assert!(UiEvent::of(Event::Ignored).is_none());
        let e = UiEvent::of(Event::MessageAdded { contact_hex: "ab".into(), message_id: 3 }).expect("event");
        assert_eq!((e.kind, e.id), ("message", 3));
    }
}
