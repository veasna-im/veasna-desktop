//! Stickers (veasna-core PROTOCOL §5.6): send a reference, show a checked file, look up a pack on
//! a Main Server. The window never fetches anything itself: every file comes through here and is
//! used only when it is exactly the file its reference names.

use crate::{App, Res, now, plain, root_of};
use base64::Engine as _;
use tauri::State;
use veasna_core::Message;
use veasna_core::stickers::{self, Source, Sticker};

/// Sends a sticker to a contact or group; its emoji is the message's text.
#[tauri::command]
pub async fn send_sticker(
    state: State<'_, App>,
    root_hex: String,
    sticker: Sticker,
    reply_to: Option<i64>,
) -> Res<Message> {
    let node = state.node().await?;
    let m = node.core().send_sticker(&root_of(&root_hex)?, sticker, reply_to, now()).map_err(plain)?;
    node.kick();
    Ok(m)
}

/// A sticker from a pack on a server, as a `data:image/webp` URL, or None (then the window shows
/// its emoji). Fetched once and kept in `<data>/stickers/<sha256>.webp`. Built-in stickers come
/// from the app's own copy, never from here.
#[tauri::command]
pub async fn sticker_file(state: State<'_, App>, sticker: Sticker) -> Res<Option<String>> {
    if !matches!(sticker.check(), Some(Source::Server(_) | Source::P2p(_))) {
        return Ok(None);
    }
    let dir = state.data.join("stickers");
    let path = dir.join(format!("{}.webp", sticker.sha256));
    let data = match std::fs::read(&path) {
        Ok(d) if sticker.file_matches(&d) => d,
        _ => {
            let Ok(d) = stickers::fetch_file(&sticker).await else { return Ok(None) };
            std::fs::create_dir_all(&dir).map_err(|e| e.to_string())?;
            let tmp = dir.join(format!(".{}-{}", sticker.sha256, std::process::id()));
            std::fs::write(&tmp, &d).map_err(|e| e.to_string())?;
            std::fs::rename(&tmp, &path).map_err(|e| e.to_string())?;
            d
        }
    };
    Ok(Some(format!("data:image/webp;base64,{}", base64::engine::general_purpose::STANDARD.encode(data))))
}

/// A pack on a Main Server (`src` = `server:<host>`), as its public JSON.
#[tauri::command]
pub async fn sticker_pack(src: String, pack: String) -> Res<String> {
    stickers::fetch_pack(&src, &pack).await
}
