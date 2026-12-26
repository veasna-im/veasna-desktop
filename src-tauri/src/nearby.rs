//! Nearby (PROTOCOL §6.6): chat with people on this network who have Nearby open, with Lite and
//! Nokor IM. Off until the person turns it on; nothing is kept.

use crate::settings::Settings;
use crate::{App, Res};
use serde::Serialize;
use std::sync::Arc;
use tauri::{AppHandle, Emitter, State};
use veasna_core::nearby::{Nearby, NearbyMessage, NearbyPerson, NearbyState};

#[derive(Clone, Debug, Serialize)]
pub struct PersonView {
    key_hex: String,
    name: String,
    emoji: String,
    /// "new", "waiting" (you waved), "asked" (they waved), "open".
    status: &'static str,
    here: bool,
    wave_text: String,
    last_text: String,
    last_ms: i64,
    unread: u32,
    they_offer_contact: bool,
    i_offered_contact: bool,
    shake_at_ms: Option<i64>,
    shake_match: bool,
}

impl From<NearbyPerson> for PersonView {
    fn from(p: NearbyPerson) -> Self {
        Self {
            key_hex: p.key_hex,
            name: p.name,
            emoji: p.emoji,
            status: p.status.as_str(),
            here: p.here,
            wave_text: p.wave_text,
            last_text: p.last_text,
            last_ms: p.last_ms,
            unread: p.unread,
            they_offer_contact: p.they_offer_contact,
            i_offered_contact: p.i_offered_contact,
            shake_at_ms: p.shake_at_ms,
            shake_match: p.shake_match,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct StateView {
    on: bool,
    name: String,
    emoji: String,
    visible_until_ms: i64,
    my_shake_at_ms: Option<i64>,
    people: Vec<PersonView>,
    more_waiting: u32,
}

fn view(on: bool, s: NearbyState) -> StateView {
    StateView {
        on,
        name: s.name,
        emoji: s.emoji,
        visible_until_ms: s.visible_until_ms,
        my_shake_at_ms: s.my_shake_at_ms,
        people: s.people.into_iter().map(Into::into).collect(),
        more_waiting: s.more_waiting,
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct MessageView {
    id: String,
    mine: bool,
    text: String,
    at_ms: i64,
}

impl From<NearbyMessage> for MessageView {
    fn from(m: NearbyMessage) -> Self {
        Self { id: m.id, mine: m.mine, text: m.text, at_ms: m.at_ms }
    }
}

fn run(state: &App) -> Option<Arc<Nearby>> {
    state.nearby.lock().unwrap_or_else(|p| p.into_inner()).clone().filter(|n| !n.stopped())
}

fn need(state: &App) -> Res<Arc<Nearby>> {
    run(state).ok_or_else(|| "Nearby is off.".to_string())
}

/// The name and emoji to show: saved ones, else the account's first name and 👋.
async fn profile(state: &App) -> (String, String) {
    let s = Settings::load(&state.data_dir());
    let mut name = s.nearby_name.clone();
    if name.is_empty()
        && let Ok(node) = state.node().await
    {
        name = node.core().name().split_whitespace().next().unwrap_or("").to_owned();
    }
    (name, if s.nearby_emoji.is_empty() { "👋".into() } else { s.nearby_emoji })
}

#[tauri::command]
pub async fn nearby_state(state: State<'_, App>) -> Res<StateView> {
    Ok(match run(&state) {
        Some(n) => view(true, n.state()),
        None => {
            let (name, emoji) = profile(&state).await;
            view(false, NearbyState { name, emoji, ..Default::default() })
        }
    })
}

/// Turns Nearby on, or changes the name and emoji shown.
#[tauri::command]
pub async fn nearby_open(
    app: AppHandle,
    state: State<'_, App>,
    name: String,
    emoji: String,
) -> Res<StateView> {
    let name = name.trim().to_owned();
    if name.is_empty() {
        return Err("Choose a name to show on Nearby.".into());
    }
    let data = state.data_dir();
    let mut s = Settings::load(&data);
    s.nearby_name = name.clone();
    s.nearby_emoji = emoji.trim().to_owned();
    s.save(&data)?;
    if let Some(n) = run(&state) {
        n.set_profile(&name, &emoji);
        n.stay(0);
        return Ok(view(true, n.state()));
    }
    let n = Nearby::start(&name, &emoji).await.map_err(|e| format!("Nearby could not start: {e}."))?;
    *state.nearby.lock().unwrap_or_else(|p| p.into_inner()) = Some(n.clone());
    let node = state.node().await.ok();
    let mut rx = n.subscribe();
    let weak = Arc::downgrade(&n);
    tauri::async_runtime::spawn(async move {
        // Waves already told about, so each one alerts once.
        let mut told = std::collections::HashSet::new();
        while rx.recv().await.is_ok() {
            let Some(n) = weak.upgrade() else { break };
            for p in n.state().people {
                if p.status == veasna_core::nearby::Status::Asked && told.insert(p.key_hex.clone()) {
                    crate::nearby_alert(&app, &p.emoji, &p.name);
                }
            }
            // Both offered their cards: add them as a contact.
            for (_, card) in n.take_cards() {
                if let Some(node) = &node {
                    let _ = crate::add_link(node, &card, "Met on Nearby");
                }
            }
            let _ = app.emit("nearby", ());
            if n.stopped() {
                break;
            }
        }
    });
    n.scan().await;
    Ok(view(true, n.state()))
}

/// The Nearby page was left: off, unless it should stay visible.
#[tauri::command]
pub async fn nearby_close(state: State<'_, App>) -> Res<()> {
    if let Some(n) = run(&state) {
        n.close().await;
    }
    Ok(())
}

#[tauri::command]
pub async fn nearby_stop(state: State<'_, App>) -> Res<()> {
    if let Some(n) = run(&state) {
        n.stop().await;
    }
    Ok(())
}

/// Stays visible this many minutes after leaving the page (at most 30); 0 cancels.
#[tauri::command]
pub async fn nearby_stay(state: State<'_, App>, minutes: u32) -> Res<()> {
    need(&state)?.stay(minutes);
    Ok(())
}

#[tauri::command]
pub async fn nearby_scan(state: State<'_, App>) -> Res<()> {
    if let Some(n) = run(&state) {
        n.scan().await;
    }
    Ok(())
}

/// Triggers a simulated shake beacon (PROTOCOL §6.6.1).
#[tauri::command]
pub async fn nearby_shake(state: State<'_, App>) -> Res<i64> {
    Ok(need(&state)?.shake().await)
}

/// Sends text: a wave when there is no chat yet.
#[tauri::command]
pub async fn nearby_send(state: State<'_, App>, key_hex: String, text: String) -> Res<()> {
    need(&state)?.send(&key_hex, &text).await.map_err(|e| e.0)
}

/// "accept", "ignore" or "block".
#[tauri::command]
pub async fn nearby_answer(state: State<'_, App>, key_hex: String, answer: String) -> Res<()> {
    let n = need(&state)?;
    match answer.as_str() {
        "accept" => n.accept(&key_hex).await.map_err(|e| e.0),
        "ignore" => {
            n.ignore(&key_hex);
            Ok(())
        }
        "block" => {
            n.block(&key_hex);
            Ok(())
        }
        _ => Err("Unknown answer.".into()),
    }
}

/// Offers your contact card. True when they had offered theirs too and were added.
#[tauri::command]
pub async fn nearby_add_contact(state: State<'_, App>, key_hex: String) -> Res<bool> {
    let n = need(&state)?;
    let node = state.node().await?;
    let mine = crate::link_of(&node)?;
    match n.add_contact(&key_hex, &mine).await.map_err(|e| e.0)? {
        Some(card) => {
            crate::add_link(&node, &card, "Met on Nearby")?;
            Ok(true)
        }
        None => Ok(false),
    }
}

/// A chat's messages, oldest first; marks it read.
#[tauri::command]
pub async fn nearby_messages(state: State<'_, App>, key_hex: String) -> Res<Vec<MessageView>> {
    Ok(run(&state).map(|n| n.messages(&key_hex).into_iter().map(Into::into).collect()).unwrap_or_default())
}
