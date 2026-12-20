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

/// A pack as JSON: from its Main Server, or a P2P pack from one of `relays` (the relays its
/// stickers name), its signature checked by the engine (PROTOCOL §5.6.3).
#[tauri::command]
pub async fn sticker_pack(src: String, pack: String, relays: Option<Vec<String>>) -> Res<String> {
    stickers::fetch_pack_via(&src, &pack, &relays.unwrap_or_default()).await
}

/// A picture made into a sticker file, for the pack maker.
#[derive(serde::Serialize)]
pub struct Made {
    /// The WebP file, base64.
    webp: String,
    w: u32,
    h: u32,
    /// The file the person picked (for error lines).
    name: String,
    /// Why it couldn't be made, if it couldn't.
    error: Option<String>,
}

/// Whether this computer can cut the subject out of a picture (macOS 14 and later).
#[tauri::command]
pub fn sticker_cutout_available() -> bool {
    crate::cutout::available()
}

/// Makes each picked picture into a sticker file (512 px WebP under 256 KiB), PROTOCOL §5.6.3.
/// With `cutout`, the subject is lifted out of each picture first where this computer can; a
/// picture with no clear subject is used whole.
#[tauri::command]
pub async fn make_stickers(paths: Vec<String>, cutout: Option<bool>) -> Res<Vec<Made>> {
    let cutout = cutout.unwrap_or(false) && crate::cutout::available();
    tauri::async_runtime::spawn_blocking(move || {
        paths
            .into_iter()
            .take(100)
            .map(|p| {
                let name = std::path::Path::new(&p)
                    .file_name()
                    .map(|n| n.to_string_lossy().into_owned())
                    .unwrap_or_default();
                let made = std::fs::metadata(&p)
                    .ok()
                    .filter(|m| m.len() as usize <= veasna_core::sticker_maker::MAX_SOURCE_BYTES)
                    .and_then(|_| std::fs::read(&p).ok())
                    .ok_or_else(|| "That picture is too big or can't be read.".to_string())
                    .map(|d| if cutout { crate::cutout::cut_out(&d).unwrap_or(d) } else { d })
                    .and_then(|d| veasna_core::sticker_maker::make_sticker(&d));
                match made {
                    Ok(m) => Made {
                        webp: base64::engine::general_purpose::STANDARD.encode(&m.webp),
                        w: m.w,
                        h: m.h,
                        name,
                        error: None,
                    },
                    Err(e) => Made { webp: String::new(), w: 0, h: 0, name, error: Some(e) },
                }
            })
            .collect()
    })
    .await
    .map_err(|e| e.to_string())
}

/// One sticker of a pack being published.
#[derive(serde::Deserialize)]
pub struct NewOne {
    id: String,
    webp: String,
    emoji: String,
    #[serde(default)]
    keywords: Vec<String>,
}

/// Publishes (or updates) one of this person's own packs to their relays; returns its JSON.
#[tauri::command]
pub async fn publish_sticker_pack(
    state: State<'_, App>,
    pack: String,
    title: String,
    icon: String,
    stickers: Vec<NewOne>,
) -> Res<String> {
    let node = state.node().await?;
    let mut list = Vec::with_capacity(stickers.len());
    for s in stickers {
        let webp = base64::engine::general_purpose::STANDARD
            .decode(s.webp.as_bytes())
            .map_err(|_| "A sticker's file is damaged.".to_string())?;
        list.push(stickers::NewSticker { id: s.id, webp, emoji: s.emoji, keywords: s.keywords });
    }
    let v = node.publish_sticker_pack(&pack, &title, &icon, list).await.map_err(|e| e.to_string())?;
    Ok(v.to_string())
}

/// This person's own packs, as JSON each; hands them to their relays again in the background so
/// the relays keep them.
#[tauri::command]
pub async fn my_sticker_packs(state: State<'_, App>) -> Res<Vec<String>> {
    let node = state.node().await?;
    let packs = node.core().own_sticker_packs().map_err(plain)?;
    if !packs.is_empty() {
        let n = node.clone();
        tauri::async_runtime::spawn(async move {
            n.renew_sticker_packs().await;
        });
    }
    Ok(packs.iter().filter_map(|p| p.json()).map(|v| v.to_string()).collect())
}

/// Takes one of this person's packs down from their relays.
#[tauri::command]
pub async fn remove_sticker_pack(state: State<'_, App>, pack: String) -> Res<()> {
    let node = state.node().await?;
    node.remove_sticker_pack(&pack).await.map_err(|e| e.to_string())
}
