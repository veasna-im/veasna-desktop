//! Veasna Lite for desktops: Tauri commands over `veasna-core`. The window holds no keys and no
//! protocol logic: it asks these commands and renders what they return (AGENTS.md rule 1).

mod avatar;
mod cutout;
mod drop;
#[cfg(feature = "inspect")]
mod inspect;
mod links;
mod media_protocol;
mod nearby;
mod photos;
mod pictures;
mod preview;
mod profiles;
mod qr;
mod relay_admin;
mod saved;
mod settings;
mod stickers;
mod vault;
mod video;
mod words;

use serde::Serialize;
use settings::Settings;
use std::path::{Path, PathBuf};
use std::sync::Arc;
use tauri::{AppHandle, Emitter, Manager, State};
use tokio::sync::Mutex;
use veasna_core::media::FileMeta;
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
        E::EmojiInName => "Names can't contain emoji.".into(),
        E::Invalid(what) if what.contains("empty") => "Write something first.".into(),
        E::Invalid(what) if what.contains("name") => "Use a shorter name.".into(),
        E::Invalid(what) if what.contains("picture") => {
            "That picture can't be used. Pick a JPEG, PNG or WebP picture.".into()
        }
        E::Invalid(what) if what.contains("large") || what.contains("long") => {
            "That is too big to send.".into()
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

/// The app's state: its base folder, the active profile id, and once open, the running device.
pub struct App {
    base_data: PathBuf,
    active_profile: std::sync::Mutex<String>,
    /// Held while an account opens, closes, restarts or is switched, so two of these never overlap
    /// (a restart for a new relay list must not open the account a switch is opening).
    lifecycle: Mutex<()>,
    node: Mutex<Option<Arc<Node>>>,
    key_home: std::sync::Mutex<Option<vault::KeyHome>>,
    /// The account another device removed this computer from (PROTOCOL §4.7.1), while it is chosen.
    removed: std::sync::Mutex<Option<String>>,
    /// The code this device shows and waits on, if any.
    pairing: std::sync::Mutex<Option<tauri::async_runtime::JoinHandle<()>>>,
    /// A new device asking to join this account, waiting for the person's answer (§8).
    link_offer: Mutex<Option<veasna_core::net::LinkOffer>>,
    /// The Nearby run, while it is on (PROTOCOL §6.6).
    nearby: std::sync::Mutex<Option<Arc<veasna_core::nearby::Nearby>>>,
    /// Files saved from chats: the only ones the chat's Open opens.
    saved: saved::Saved,
}

impl App {
    pub fn profile_id(&self) -> String {
        self.active_profile.lock().unwrap_or_else(|p| p.into_inner()).clone()
    }

    pub fn set_profile_id(&self, id: String) {
        *self.active_profile.lock().unwrap_or_else(|p| p.into_inner()) = id;
    }

    pub fn data_dir(&self) -> PathBuf {
        profiles::dir_of(&self.base_data, &self.profile_id())
    }

    fn db(&self) -> PathBuf {
        self.data_dir().join("account.db")
    }

    /// Another device removed this computer from the current account: it stays closed.
    fn removed(&self) -> bool {
        self.removed.lock().unwrap_or_else(|p| p.into_inner()).as_deref() == Some(&self.profile_id())
    }

    fn set_removed(&self) {
        *self.removed.lock().unwrap_or_else(|p| p.into_inner()) = Some(self.profile_id());
    }

    async fn node(&self) -> Res<Arc<Node>> {
        self.node.lock().await.clone().ok_or_else(|| "Your account is not open yet.".to_string())
    }
}

/// Stops the active account's network node, pairing task, and Nearby session cleanly. The caller
/// holds `lifecycle`.
async fn stop_active(state: &App) {
    pair_stop(state);
    let nearby = state.nearby.lock().unwrap_or_else(|p| p.into_inner()).take();
    if let Some(n) = nearby {
        n.stop().await;
    }
    let _ = state.link_offer.lock().await.take();
    if let Some(node) = state.node.lock().await.take() {
        node.shutdown().await;
    }
    *state.key_home.lock().unwrap_or_else(|p| p.into_inner()) = None;
}

/// Keeps the active profile's name and fingerprint in sync inside `profiles.json`.
fn sync_profile_meta(state: &App, name: &str, fingerprint: &str) {
    let id = state.profile_id();
    let mut reg = profiles::Registry::load(&state.base_data);
    reg.upsert(&id, name, fingerprint);
    let _ = reg.save(&state.base_data);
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
        own_relays_only: false,
        bind: None,
        app: format!("veasna-desktop/{}", env!("CARGO_PKG_VERSION")),
        beacon: s.lan,
        mailboxes: s.mailbox_addrs(),
        device_name: format!("Veasna Lite on {}", settings::os_name()),
        relay_list_urls: relay_list_urls(),
        lease_rank: Some(2),
        quick_drop: s.lan.then(|| drop::folder(&s, data)),
    })
}

/// More places to fetch the signed relay list from (PROTOCOL §10), usually none: veasna-core has
/// the current list built in, the app fetches newer ones from the relays in it, and peers pass
/// them on. A build can name some in `VEASNA_RELAY_LIST_URLS` (comma-separated); the same variable
/// at run time overrides it.
fn relay_list_urls() -> Vec<String> {
    let from = std::env::var("VEASNA_RELAY_LIST_URLS")
        .ok()
        .or_else(|| option_env!("VEASNA_RELAY_LIST_URLS").map(str::to_string))
        .unwrap_or_default();
    from.split(',').map(str::trim).filter(|u| u.starts_with("https://")).map(str::to_string).collect()
}

/// Starts the device for an open account and forwards its events to the window.
async fn start(app: &AppHandle, state: &App, mut core: Core) -> Res<()> {
    if core.removed().map_err(plain)? {
        state.set_removed();
        return Err("This computer was removed from your account.".into());
    }
    // Share the public, officially signed relay list (PROTOCOL §10) across local profiles on this
    // computer so newly added accounts can use pairing codes and relays right away.
    match core.signed_relay_list().ok().flatten() {
        Some(json) if !json.is_empty() => profiles::save_shared_relay_list(&state.base_data, &json),
        _ => {
            if let Some(json) = profiles::load_shared_relay_list(&state.base_data) {
                let _ = core.offer_relay_list(&json, now());
            }
        }
    }
    let name = core.name().to_string();
    let fp = core.fingerprint();
    let data = state.data_dir();
    let node = Node::start(core, net_config(&data)?).await.map_err(|e| {
        format!("Could not start the network: {e}. Another copy of Veasna Lite may be running.")
    })?;
    sync_profile_meta(state, &name, &fp);
    if let Some(q) = node.quick_drop() {
        drop::forward(app, &q);
    }
    let mut tx_rx = node.subscribe_transfers();
    let tx_handle = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            match tx_rx.recv().await {
                Ok(ev) => {
                    let _ = tx_handle.emit("transfer", ev);
                }
                Err(tokio::sync::broadcast::error::RecvError::Lagged(_)) => {}
                Err(_) => break,
            }
        }
    });
    let mut rx = node.subscribe();
    let handle = app.clone();
    tauri::async_runtime::spawn(async move {
        loop {
            match rx.recv().await {
                Ok(Event::RelaysChanged) => {
                    // A newer relay list: start again with its relays (after any pairing ends).
                    let busy = handle
                        .state::<App>()
                        .pairing
                        .lock()
                        .unwrap_or_else(|p| p.into_inner())
                        .as_ref()
                        .is_some_and(|t| !t.inner().is_finished());
                    if !busy {
                        let h = handle.clone();
                        tauri::async_runtime::spawn(async move {
                            if let Err(e) = restart(&h, &h.state::<App>()).await {
                                tracing::warn!("restart with the new relay list: {e}");
                            }
                        });
                        break;
                    }
                }
                Ok(Event::DeviceRemoved) => {
                    // Not in this task: closing waits for whoever opens or switches an account.
                    let h = handle.clone();
                    tauri::async_runtime::spawn(async move { close_removed(&h).await });
                    break;
                }
                Ok(ev) => {
                    alert(&handle, &ev).await;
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

/// Another device removed this computer (PROTOCOL §4.7.1): closes the account and says so.
async fn close_removed(app: &AppHandle) {
    let state = app.state::<App>();
    let _turn = state.lifecycle.lock().await;
    // The person may have switched accounts meanwhile; opening the removed one finds out again.
    let this_one = state.node.lock().await.as_ref().is_some_and(|n| n.core().removed().unwrap_or(false));
    if this_one {
        state.set_removed();
        stop_active(&state).await;
        let _ = app.emit("core", UiEvent { kind: "removed", contact_hex: String::new(), id: 0 });
    }
}

/// One change for the window: it reloads what it shows for that contact.
#[derive(Clone, Debug, Serialize)]
struct UiEvent {
    /// `request`, `accepted`, `message`, `updated`, `file`, `read`, `profile`, `badges`, `refresh`,
    /// `devices` (own devices changed), `removed` (this computer was removed: read `status`), or for a code this device
    /// showed: `paired` (with the new contact) or `pair_failed`.
    kind: &'static str,
    contact_hex: String,
    /// The message id, for `message` and `file`.
    id: i64,
}

/// Tells the person files from their other device were saved, while the window is in the background.
fn drop_alert(app: &AppHandle, device: &str) {
    use tauri_plugin_notification::NotificationExt;
    if window_in_front(app) {
        return;
    }
    let _ = app
        .notification()
        .builder()
        .title("Quick Drop")
        .body(format!("Files from {device} are saved."))
        .show();
}

/// Tells the person someone on Nearby waved, while the window is in the background.
fn nearby_alert(app: &AppHandle, emoji: &str, name: &str) {
    use tauri_plugin_notification::NotificationExt;
    if window_in_front(app) {
        return;
    }
    let who = if name.trim().is_empty() {
        "Someone".to_string()
    } else {
        format!("{emoji} {name}").trim().to_string()
    };
    let _ = app
        .notification()
        .builder()
        .title("Nearby")
        .body(format!("{who} waved at you. Open Veasna Lite to answer."))
        .show();
}

/// The window is on screen and in front: the person sees new messages there.
fn window_in_front(app: &AppHandle) -> bool {
    app.get_webview_window("main").is_some_and(|w| {
        w.is_focused().unwrap_or(false)
            && w.is_visible().unwrap_or(false)
            && !w.is_minimized().unwrap_or(false)
    })
}

/// What a notification says. `text`: the person allowed message text in notifications.
fn alert_text(name: &str, m: &Message, text: bool) -> (String, String) {
    let body = match (&m.file, text) {
        (Some(_), _) if m.voice.is_some() => "Voice message".to_string(),
        _ if m.sticker.is_some() && text => format!("{} Sticker", m.text),
        _ if m.sticker.is_some() => "Sticker".to_string(),
        (Some(f), true) => format!("Sent a file: {}", f.file_name),
        (Some(_), false) => "Sent a file".to_string(),
        (None, true) => m.text.chars().take(200).collect(),
        (None, false) => "New message".to_string(),
    };
    (name.to_string(), body)
}

/// Shows a system notification for a new message or contact request while the window is in
/// the background, and keeps the unread count on the app icon. Never shows anything secret.
async fn alert(app: &AppHandle, ev: &Event) {
    use tauri_plugin_notification::NotificationExt;
    let watch =
        matches!(ev, Event::MessageAdded { .. } | Event::ContactRequest { .. } | Event::MessagesRead { .. });
    if !watch {
        return;
    }
    let state = app.state::<App>();
    let settings = Settings::load(&state.data_dir());
    let (note, unread) = {
        let node = state.node.lock().await;
        let Some(n) = node.as_ref() else { return };
        let core = n.core();
        let contacts = core.contacts().unwrap_or_default();
        let groups = core.groups().unwrap_or_default();
        // Muted chats (PROTOCOL §7.1.2) don't count on the app icon and raise no notification.
        let t = now();
        let unread: u32 = contacts
            .iter()
            .filter(|c| c.state == ContactState::Approved && c.muted_until_ms <= t)
            .map(|c| c.unread)
            .sum::<u32>()
            + groups.iter().filter(|g| !g.left && g.muted_until_ms <= t).map(|g| g.unread).sum::<u32>();
        let note = match ev {
            Event::MessageAdded { contact_hex, message_id } => {
                core.message(*message_id).ok().flatten().filter(|m| !m.outgoing && !m.deleted).and_then(|m| {
                    if let Some(g) = groups.iter().find(|g| &g.uid_hex == contact_hex && !g.left) {
                        if g.muted_until_ms > t {
                            return None;
                        }
                        // "Ana in Trip": the sender's name, then the group's.
                        let who = g
                            .members
                            .iter()
                            .find(|p| p.root_hex == m.sender_hex)
                            .map(|p| p.name.clone())
                            .filter(|n| !n.is_empty())
                            .unwrap_or_else(|| "Someone".into());
                        return Some(alert_text(&format!("{who} in {}", g.title), &m, settings.notify_text));
                    }
                    let c = contacts.iter().find(|c| {
                        &c.root_hex == contact_hex
                            && c.state == ContactState::Approved
                            && c.muted_until_ms <= t
                    })?;
                    Some(alert_text(&c.name, &m, settings.notify_text))
                })
            }
            Event::ContactRequest { name, .. } => {
                Some(("Contact request".to_string(), format!("{name} wants to add you as a contact")))
            }
            _ => None,
        };
        (note, unread)
    };
    if let Some(w) = app.get_webview_window("main") {
        let _ = w.set_badge_count(if unread == 0 { None } else { Some(i64::from(unread)) });
    }
    if let Some((title, body)) = note
        && settings.notify
        && !window_in_front(app)
        && let Err(e) = app.notification().builder().title(title).body(body).show()
    {
        tracing::warn!("notification: {e}");
    }
}

impl UiEvent {
    fn of(ev: Event) -> Option<Self> {
        let (kind, contact_hex, id) = match ev {
            Event::ContactRequest { root_hex, .. } => ("request", root_hex, 0),
            Event::ContactAccepted { root_hex } => ("accepted", root_hex, 0),
            Event::MessageAdded { contact_hex, message_id } => ("message", contact_hex, message_id),
            Event::MessageUpdated { contact_hex, .. } => ("updated", contact_hex, 0),
            Event::FileReady { contact_hex, message_id } => ("file", contact_hex, message_id),
            Event::MessagesRead { contact_hex, .. } => ("read", contact_hex, 0),
            Event::ProfileChanged { root_hex } => ("profile", root_hex, 0),
            Event::BadgesChanged { root_hex } => ("badges", root_hex, 0),
            Event::ContactsChanged | Event::HistoryAdded { .. } => ("refresh", String::new(), 0),
            Event::DevicesChanged { root_hex } => ("devices", root_hex, 0),
            Event::GroupChanged { group_hex } => ("group", group_hex, 0),
            Event::GroupInvite { group_hex, .. } => ("group_invite", group_hex, 0),
            Event::RelayAdminLinked => ("relay_admin", String::new(), 0),
            Event::Duplicate
            | Event::Ignored
            | Event::RelaysChanged
            | Event::RelayAdminInvited
            | Event::DeviceRemoved => return None,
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
    /// Another device removed this computer from the account; it stays closed.
    removed: bool,
}

#[tauri::command]
async fn status(state: State<'_, App>) -> Res<Status> {
    let account = state.db().exists();
    let backed_up = Settings::load(&state.data_dir()).backed_up;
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
                removed: false,
            }
        }
        None => Status {
            account,
            open: false,
            name: String::new(),
            fingerprint: String::new(),
            backed_up,
            key_home,
            removed: account && state.removed(),
        },
    })
}

async fn open_account_inner(app: &AppHandle, state: &App) -> Res<()> {
    if state.node.lock().await.is_some() {
        return Ok(());
    }
    let data = state.data_dir();
    let (key, home) = vault::load(&data)?;
    let store = Store::open(&state.db().to_string_lossy(), &key).map_err(|_| {
        "Could not open your account: its key does not fit. Restore it from your 24 words.".to_string()
    })?;
    let core = Core::load(store).map_err(plain)?;
    *state.key_home.lock().unwrap_or_else(|p| p.into_inner()) = Some(home);
    start(app, state, core).await
}

/// Opens the account on this computer.
#[tauri::command]
async fn open_account(app: AppHandle, state: State<'_, App>) -> Res<()> {
    let _turn = state.lifecycle.lock().await;
    open_account_inner(&app, &state).await
}

/// Lists all local accounts stored on this computer.
#[tauri::command]
async fn list_profiles(state: State<'_, App>) -> Res<Vec<profiles::ProfileView>> {
    let reg = profiles::Registry::load(&state.base_data);
    Ok(reg.views(&state.profile_id()))
}

/// Switches to another local account on this computer. If it can't be opened, the account that was
/// open comes back, so one broken account never locks the person out of the others.
#[tauri::command]
async fn switch_profile(app: AppHandle, state: State<'_, App>, id: String) -> Res<()> {
    if !profiles::valid_id(&id) {
        return Err("Unknown account.".into());
    }
    let target_dir = profiles::dir_of(&state.base_data, &id);
    if !target_dir.join("account.db").exists() {
        return Err("That account is no longer on this computer.".into());
    }
    let _turn = state.lifecycle.lock().await;
    let before = state.profile_id();
    if id == before && state.node.lock().await.is_some() {
        return Ok(());
    }
    stop_active(&state).await;
    state.set_profile_id(id);
    // `start` records the account as the active one, only once it is open.
    if let Err(e) = open_account_inner(&app, &state).await {
        if state.removed() {
            // Stay on it: its screen says what happened and can erase it.
            return Ok(());
        }
        stop_active(&state).await;
        state.set_profile_id(before);
        if state.db().exists() {
            let _ = open_account_inner(&app, &state).await;
        }
        return Err(e);
    }
    Ok(())
}

/// Closes the current account and prepares a fresh profile slot so the user can create, link, or
/// restore another account without deleting existing ones.
#[tauri::command]
async fn begin_add_profile(state: State<'_, App>) -> Res<()> {
    let _turn = state.lifecycle.lock().await;
    stop_active(&state).await;
    let new_id = profiles::next_id(&state.base_data, now());
    state.set_profile_id(new_id);
    Ok(())
}

/// Cancels adding a new account and returns to the previously active saved account.
#[tauri::command]
async fn cancel_add_profile(app: AppHandle, state: State<'_, App>) -> Res<()> {
    let _turn = state.lifecycle.lock().await;
    let reg = profiles::Registry::load(&state.base_data);
    let Some(first) = reg.profiles.iter().find(|p| p.id == reg.active).or_else(|| reg.profiles.first())
    else {
        return Ok(());
    };
    stop_active(&state).await;
    state.set_profile_id(first.id.clone());
    open_account_inner(&app, &state).await
}

/// Signs out of the current account, removing its local database and key from this computer.
/// If another local account exists, switches to it; otherwise returns to the welcome screen.
#[tauri::command]
async fn sign_out(app: AppHandle, state: State<'_, App>) -> Res<()> {
    let _turn = state.lifecycle.lock().await;
    let cur_id = state.profile_id();
    stop_active(&state).await;
    if let Err(e) = profiles::wipe_dir(&state.base_data, &cur_id) {
        // Nothing was removed: the account stays usable.
        let _ = open_account_inner(&app, &state).await;
        return Err(e);
    }
    let mut reg = profiles::Registry::load(&state.base_data);
    reg.remove(&cur_id);
    reg.save(&state.base_data)?;
    state.set_profile_id(reg.active.clone());
    if state.db().exists() {
        // The person is signed out either way; the window shows why the next account didn't open.
        let _ = open_account_inner(&app, &state).await;
    }
    Ok(())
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
    let data = state.data_dir();
    let (key, home) = vault::create(&data)?;
    *state.key_home.lock().unwrap_or_else(|p| p.into_inner()) = Some(home);
    Store::open(&state.db().to_string_lossy(), &key).map_err(plain)
}

/// Creates an account. Returns its 24 words, for the backup screen only.
#[tauri::command]
async fn create_account(app: AppHandle, state: State<'_, App>, name: String) -> Res<Vec<String>> {
    let name = check_name(&name)?;
    // Before the database file exists, so a refused name leaves nothing behind.
    veasna_core::check_own_name(&name, None).map_err(plain)?;
    let _turn = state.lifecycle.lock().await;
    let core = Core::create(new_store(&state)?, &name, now()).map_err(plain)?;
    let words = words::split(&core.phrase());
    let data = state.data_dir();
    let mut s = Settings::load(&data);
    s.backed_up = false;
    s.save(&data)?;
    start(&app, &state, core).await?;
    Ok(words)
}

/// Restores an account from its 24 words.
#[tauri::command]
async fn restore_account(app: AppHandle, state: State<'_, App>, name: String, phrase: String) -> Res<()> {
    let name = check_name(&name)?;
    // Before the database file exists, so a refused name leaves nothing behind.
    veasna_core::check_own_name(&name, None).map_err(plain)?;
    let phrase = zeroize::Zeroizing::new(words::normalise(&phrase));
    if phrase.split(' ').count() != 24 {
        return Err("Type all 24 words, in order.".into());
    }
    let _turn = state.lifecycle.lock().await;
    let data = state.data_dir();
    let store = new_store(&state)?;
    let core = match Core::restore(store, &phrase, &name, now()) {
        Ok(c) => c,
        Err(e) => {
            let _ = std::fs::remove_file(state.db());
            vault::forget(&data);
            return Err(match e {
                veasna_core::Error::Protocol(_) => {
                    "Those words don't make a valid backup. Check each word and its order.".to_string()
                }
                other => plain(other),
            });
        }
    };
    let mut s = Settings::load(&data);
    s.backed_up = true;
    s.save(&data)?;
    start(&app, &state, core).await
}

/// The 24 words again (Settings → Back up), shown behind a warning.
#[tauri::command]
async fn account_words(state: State<'_, App>) -> Res<Vec<String>> {
    Ok(words::split(&state.node().await?.core().phrase()))
}

/// Writes the 24 recovery words to a text file chosen by the user in the save dialog.
#[tauri::command]
async fn save_account_words(state: State<'_, App>, path: String) -> Res<()> {
    let phrase = state.node().await?.core().phrase();
    let list = words::split(&phrase);
    let mut text = zeroize::Zeroizing::new(String::from(
        "Veasna Lite — 24-Word Recovery Phrase\n\
         Keep this file private and offline. Anyone with these words can access your account.\n\n",
    ));
    for (i, w) in list.iter().enumerate() {
        text.push_str(&format!("{:>2}. {w}\n", i + 1));
    }
    text.push_str("\nSingle line:\n");
    text.push_str(&list.join(" "));
    text.push('\n');

    #[cfg(unix)]
    {
        use std::io::Write;
        use std::os::unix::fs::{OpenOptionsExt, PermissionsExt};
        let mut f = std::fs::OpenOptions::new()
            .write(true)
            .create(true)
            .truncate(true)
            .mode(0o600)
            .open(&path)
            .map_err(|_| "Could not save the backup file there. Pick another folder.".to_string())?;
        // `mode` only counts for a new file: replacing one must not keep it readable by others.
        f.set_permissions(std::fs::Permissions::from_mode(0o600))
            .map_err(|_| "Could not make the backup file private. Pick another folder.".to_string())?;
        f.write_all(text.as_bytes())
            .map_err(|_| "Could not write the backup file. Pick another folder.".to_string())?;
    }
    #[cfg(not(unix))]
    {
        std::fs::write(&path, text.as_bytes())
            .map_err(|_| "Could not save the backup file there. Pick another folder.".to_string())?;
    }
    Ok(())
}

/// The person checked their words.
#[tauri::command]
async fn confirm_backup(state: State<'_, App>) -> Res<()> {
    let data = state.data_dir();
    let mut s = Settings::load(&data);
    s.backed_up = true;
    s.save(&data)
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

// ---------------------------------------------------------------------------------------------
// Groups (PROTOCOL §4.8). A group's id stands wherever a chat takes a contact's root.

/// Groups this account is or was in.
#[tauri::command]
async fn groups(state: State<'_, App>) -> Res<Vec<veasna_core::Group>> {
    let node = state.node().await?;
    node.core().groups().map_err(plain)
}

/// Starts a group with approved contacts: 50 people at most, you included.
#[tauri::command]
async fn create_group(state: State<'_, App>, title: String, members: Vec<String>) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let roots = members.iter().map(|m| root_of(m)).collect::<Res<Vec<_>>>()?;
    let g = node.core().create_group(&title, &roots, now()).map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// Renames a group and/or sets who is in it. Everyone left in gets a new key.
#[tauri::command]
async fn update_group(
    state: State<'_, App>,
    uid_hex: String,
    title: Option<String>,
    members: Option<Vec<String>>,
) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let roots = members.map(|m| m.iter().map(|r| root_of(r)).collect::<Res<Vec<_>>>()).transpose()?;
    let g = node
        .core()
        .update_group(&root_of(&uid_hex)?, title.as_deref(), roots.as_deref(), now())
        .map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// Leaves a group. The history stays on this computer. The last admin makes someone else admin
/// first (PROTOCOL §4.8.7).
#[tauri::command]
async fn leave_group(state: State<'_, App>, uid_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.core().leave_group(&root_of(&uid_hex)?, now()).map_err(group_error)?;
    node.kick();
    Ok(())
}

/// Becomes the admin of a group that has none (PROTOCOL §4.8.7).
#[tauri::command]
async fn claim_group_admin(state: State<'_, App>, uid_hex: String) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let g = node.core().claim_group_admin(&root_of(&uid_hex)?, now()).map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// Takes the admin right from a member, or steps down when it is this account (§4.8.7).
#[tauri::command]
async fn remove_group_admin(
    state: State<'_, App>,
    uid_hex: String,
    root_hex: String,
) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let g = node
        .core()
        .remove_group_admin(&root_of(&uid_hex)?, &root_of(&root_hex)?, now())
        .map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// The owner hands the group to a member, who becomes an admin too (§4.8.7).
#[tauri::command]
async fn make_group_owner(
    state: State<'_, App>,
    uid_hex: String,
    root_hex: String,
) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let g = node
        .core()
        .make_group_owner(&root_of(&uid_hex)?, &root_of(&root_hex)?, now())
        .map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// Claims a group back after the members replaced this account while it was away (§4.8.7.1).
#[tauri::command]
async fn claim_group_back(state: State<'_, App>, uid_hex: String) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let g = node.core().claim_group_back(&root_of(&uid_hex)?, now()).map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// Makes members admins too (§4.8.7).
#[tauri::command]
async fn make_group_admins(
    state: State<'_, App>,
    uid_hex: String,
    members: Vec<String>,
) -> Res<veasna_core::Group> {
    let node = state.node().await?;
    let roots = members.iter().map(|m| root_of(m)).collect::<Res<Vec<_>>>()?;
    let g = node.core().make_group_admins(&root_of(&uid_hex)?, &roots, now()).map_err(group_error)?;
    node.kick();
    Ok(g)
}

/// Invites a contact into a group; they join when they accept (§4.8.8).
#[tauri::command]
async fn invite_to_group(state: State<'_, App>, uid_hex: String, root_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.core().invite_to_group(&root_of(&uid_hex)?, &root_of(&root_hex)?, now()).map_err(group_error)?;
    node.kick();
    Ok(())
}

/// Invites into groups waiting for an answer, newest first.
#[tauri::command]
async fn group_invites(state: State<'_, App>) -> Res<Vec<veasna_core::GroupInviteView>> {
    let node = state.node().await?;
    node.core().group_invites(now()).map_err(plain)
}

/// Accepts or declines an invite into a group (§4.8.8).
#[tauri::command]
async fn answer_group_invite(state: State<'_, App>, group_hex: String, accept: bool) -> Res<()> {
    let node = state.node().await?;
    node.core().answer_group_invite(&root_of(&group_hex)?, accept, now()).map_err(group_error)?;
    node.kick();
    Ok(())
}

fn group_error(e: veasna_core::Error) -> String {
    match e {
        veasna_core::Error::NotAContact => "Only your contacts can be added to a group.".into(),
        veasna_core::Error::Invalid(m) if !m.is_empty() => format!("{}{}.", m[..1].to_uppercase(), &m[1..]),
        e => plain(e),
    }
}

/// How this computer is connected, for the status line. `None` while the account is closed.
#[tauri::command]
async fn connection(state: State<'_, App>) -> Res<Option<veasna_core::net::NetStatus>> {
    Ok(state.node.lock().await.as_ref().map(|n| n.status()))
}

/// My contact link, to share.
#[tauri::command]
async fn my_link(state: State<'_, App>) -> Res<String> {
    let node = state.node().await?;
    link_of(&node)
}

fn link_of(node: &Node) -> Res<String> {
    // The home relay and a second one we keep a session on (PROTOCOL §3.1 tag 0x03).
    let mut relays = node.my_relays();
    if relays.is_empty() {
        relays.extend(node.addr().addrs.iter().find_map(|a| match a {
            iroh::TransportAddr::Relay(u) => Some(u.to_string()),
            _ => None,
        }));
    }
    let link = node.core().card_link_relays(&relays, &[], now()).map_err(plain)?;
    Ok(link)
}

#[tauri::command]
async fn add_contact(state: State<'_, App>, link: String, note: String) -> Res<String> {
    let node = state.node().await?;
    add_link(&node, &link, &note)
}

fn add_link(node: &Node, link: &str, note: &str) -> Res<String> {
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

/// Unblocks a person: they are no longer a contact and may send a new request.
#[tauri::command]
async fn unblock_contact(state: State<'_, App>, root_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.core().unblock(&root_of(&root_hex)?, now()).map_err(plain)?;
    node.kick();
    Ok(())
}

/// Messages with these words, in every chat, newest first.
#[tauri::command]
async fn search(state: State<'_, App>, query: String) -> Res<Vec<veasna_core::SearchHit>> {
    let node = state.node().await?;
    let hits = node.core().search(&query, 50).map_err(plain)?;
    Ok(hits)
}

/// My contact link as a QR code, an SVG picture in a data URL, for someone to scan.
#[tauri::command]
async fn my_qr(state: State<'_, App>) -> Res<String> {
    use base64::Engine;
    let svg = qr::svg(&my_link(state).await?)?;
    Ok(format!("data:image/svg+xml;base64,{}", base64::engine::general_purpose::STANDARD.encode(svg)))
}

/// Reads a QR code from a picture the person picked. Returns the text in it.
#[tauri::command]
async fn scan_picture(path: String) -> Res<String> {
    tauri::async_runtime::spawn_blocking(move || qr::read_file(Path::new(&path)))
        .await
        .map_err(|_| "Could not read that picture.".to_string())?
}

/// Network failures while pairing, in plain words.
fn pair_error(e: veasna_core::net::NetError) -> String {
    use veasna_core::net::NetError as N;
    match e {
        N::Pairing(words) => words,
        N::Timeout | N::Connect(_) | N::Io(_) => {
            "Couldn't reach the pairing service. Check the internet connection and try again.".into()
        }
        N::Refused(why) if why.contains("rate") => {
            "Too many codes in a short time. Wait a few minutes.".into()
        }
        other => format!("Pairing didn't work: {other}."),
    }
}

/// Makes an 8-digit pairing code and waits for the other device in the background (up to 3
/// minutes). The window hears `paired` or `pair_failed`.
#[tauri::command]
async fn pair_show(app: AppHandle, state: State<'_, App>) -> Res<String> {
    pair_stop(&state);
    let node = state.node().await?;
    let p = node.pair_open().await.map_err(pair_error)?;
    let code = p.code.display();
    let task = tauri::async_runtime::spawn(async move {
        let ui = match node.pair_wait(p).await {
            Ok(root) => UiEvent { kind: "paired", contact_hex: hex::encode(root), id: 0 },
            Err(e) => {
                let _ = app.emit("pair_error", pair_error(e));
                UiEvent { kind: "pair_failed", contact_hex: String::new(), id: 0 }
            }
        };
        let _ = app.emit("core", ui);
    });
    *state.pairing.lock().unwrap_or_else(|p| p.into_inner()) = Some(task);
    Ok(code)
}

fn pair_stop(state: &App) {
    if let Some(t) = state.pairing.lock().unwrap_or_else(|p| p.into_inner()).take() {
        t.abort();
    }
}

/// Stops waiting on the code this device showed.
#[tauri::command]
async fn pair_cancel(state: State<'_, App>) -> Res<()> {
    pair_stop(&state);
    Ok(())
}

/// Pairs with a code the other device shows. Returns the new contact.
#[tauri::command]
async fn pair_join(state: State<'_, App>, code: String) -> Res<String> {
    let node = state.node().await?;
    let root = node.pair_join(code.trim()).await.map_err(pair_error)?;
    Ok(hex::encode(root))
}

// ---------------------------------------------------------------------------------------------
// Own devices and linking (PROTOCOL §4.7, §8)

#[derive(Serialize)]
struct DeviceView {
    /// The device's signing key, hex.
    id: String,
    /// What it was called when it was linked here, if known.
    name: String,
    this: bool,
    /// When it joined the account.
    since_ms: i64,
    /// `android`, `ios` or `computer`; empty if not known yet.
    kind: String,
    /// When this computer last heard from it; 0 if never.
    seen_ms: i64,
}

/// The devices of this account.
#[tauri::command]
async fn own_devices(state: State<'_, App>) -> Res<Vec<DeviceView>> {
    let node = state.node().await?;
    let names = Settings::load(&state.data_dir()).device_names;
    let list = node.core().own_devices(now()).map_err(plain)?;
    Ok(list
        .into_iter()
        .map(|d| DeviceView {
            name: names.get(&d.device_hex).cloned().unwrap_or_default(),
            id: d.device_hex,
            this: d.this,
            since_ms: d.issued_ms,
            kind: d.kind,
            seen_ms: d.seen_ms,
        })
        .collect())
}

/// Removes another device of this account (PROTOCOL §4.7.1). Returns the titles of groups where
/// only an admin can change the key.
#[tauri::command]
async fn remove_device(state: State<'_, App>, id: String) -> Res<Vec<String>> {
    let node = state.node().await?;
    let device = root_of(&id)?;
    let done = node.core().remove_own_device(&device, now()).map_err(plain)?;
    node.kick();
    Ok(done.groups_open)
}

/// The 4 emoji of the check, and their names for screen readers.
#[derive(Clone, Serialize)]
struct Check {
    emoji: Vec<String>,
    names: Vec<String>,
}

fn check_of(sas: [u8; 4]) -> Check {
    let pick = |i: &u8| veasna_proto::link::EMOJI[usize::from(*i) % 64];
    Check {
        emoji: sas.iter().map(|i| pick(i).0.to_string()).collect(),
        names: sas.iter().map(|i| pick(i).1.to_string()).collect(),
    }
}

#[derive(Serialize)]
struct LinkAsk {
    device_name: String,
    check: Check,
}

/// Joins the code (or scanned QR link) a new device shows, and returns who asks. Nothing is
/// given away until `link_approve`.
#[tauri::command]
async fn link_join(state: State<'_, App>, code: String) -> Res<LinkAsk> {
    let node = state.node().await?;
    let offer = node.link_join(code.trim()).await.map_err(pair_error)?;
    let ask = LinkAsk {
        device_name: if offer.device_name.trim().is_empty() {
            "A new device".into()
        } else {
            offer.device_name.clone()
        },
        check: check_of(offer.check),
    };
    if let Some(old) = state.link_offer.lock().await.replace(offer) {
        node.link_decline(old).await;
    }
    Ok(ask)
}

/// The person saw the same 4 emoji on both devices: give the new device the account.
#[tauri::command]
async fn link_approve(state: State<'_, App>) -> Res<()> {
    let node = state.node().await?;
    let offer = state.link_offer.lock().await.take().ok_or("The new device stopped waiting. Start again.")?;
    let name = offer.device_name.clone();
    // The certificate names its signing key; remember what it is called.
    let before: Vec<String> =
        node.core().own_devices(now()).map_err(plain)?.into_iter().map(|d| d.device_hex).collect();
    node.link_approve(offer).await.map_err(pair_error)?;
    if let Ok(after) = node.core().own_devices(now())
        && let Some(new) = after.into_iter().find(|d| !before.contains(&d.device_hex))
    {
        let data = state.data_dir();
        let mut s = Settings::load(&data);
        s.device_names.insert(new.device_hex, name);
        s.save(&data)?;
    }
    Ok(())
}

/// Says no to the device that asked.
#[tauri::command]
async fn link_decline(state: State<'_, App>) -> Res<()> {
    let node = state.node().await?;
    if let Some(o) = state.link_offer.lock().await.take() {
        node.link_decline(o).await;
    }
    Ok(())
}

#[derive(Serialize)]
struct LinkShow {
    /// The digits, or the `veasna://link/…` text of the QR code.
    code: String,
    /// The QR code as an SVG data URL (QR only).
    qr_svg: Option<String>,
}

/// On a computer with no account: shows a code for a device that has one, and waits in the
/// background (up to 3 minutes). The window hears `link` events: `check` (with the emoji),
/// then `linked`, or `failed` with the reason.
#[tauri::command]
async fn link_new_show(app: AppHandle, state: State<'_, App>, qr: bool) -> Res<LinkShow> {
    pair_stop(&state);
    if state.db().exists() {
        return Err("There is already an account on this computer.".into());
    }
    let link = veasna_core::net::NewDeviceLink::open(&relay_list_urls(), qr).await.map_err(pair_error)?;
    let code = link.code.display().to_string();
    let qr_svg = if qr {
        use base64::Engine;
        let svg = qr::svg(&code)?;
        Some(format!("data:image/svg+xml;base64,{}", base64::engine::general_purpose::STANDARD.encode(svg)))
    } else {
        None
    };
    let task = tauri::async_runtime::spawn(async move {
        let name = format!("Veasna Lite on {}", settings::os_name());
        let app_name = format!("veasna-desktop/{}", env!("CARGO_PKG_VERSION"));
        let h = app.clone();
        let r = link
            .finish(&name, &app_name, move |sas| {
                let _ = h.emit(
                    "link",
                    LinkEvent { kind: "check", check: Some(check_of(sas)), error: String::new() },
                );
            })
            .await;
        let ev = match r {
            Ok(linked) => match finish_link(&app, linked).await {
                Ok(()) => LinkEvent { kind: "linked", check: None, error: String::new() },
                Err(e) => LinkEvent { kind: "failed", check: None, error: e },
            },
            Err(e) => LinkEvent { kind: "failed", check: None, error: pair_error(e) },
        };
        let _ = app.emit("link", ev);
    });
    *state.pairing.lock().unwrap_or_else(|p| p.into_inner()) = Some(task);
    Ok(LinkShow { code, qr_svg })
}

#[derive(Clone, Serialize)]
struct LinkEvent {
    kind: &'static str,
    check: Option<Check>,
    error: String,
}

/// Keeps the account the other device gave and starts.
async fn finish_link(app: &AppHandle, linked: veasna_core::net::Linked) -> Res<()> {
    let state = app.state::<App>();
    let _turn = state.lifecycle.lock().await;
    let data = state.data_dir();
    let store = new_store(&state)?;
    let mut core = match Core::from_link(store, &linked.grant, linked.dev, now()) {
        Ok(c) => c,
        Err(e) => {
            let _ = std::fs::remove_file(state.db());
            vault::forget(&data);
            return Err(plain(e));
        }
    };
    let _ = core.offer_relay_list(&linked.relay_list_json, now());
    // The 24 words are already backed up on the other device's account.
    let mut s = Settings::load(&data);
    s.backed_up = true;
    s.save(&data)?;
    start(app, &state, core).await
}

/// Stops showing the link code.
#[tauri::command]
async fn link_new_cancel(state: State<'_, App>) -> Res<()> {
    pair_stop(&state);
    Ok(())
}

/// Where this account stands with the loopback test contact: `add`, `pending`, `contact`,
/// `blocked` or `own`.
#[tauri::command]
async fn loopback_state(state: State<'_, App>) -> Res<veasna_core::loopback::State> {
    state.node().await?.core().loopback_state().map_err(plain)
}

/// Asks the loopback test contact to chat. Returns her contact.
#[tauri::command]
async fn add_loopback(state: State<'_, App>) -> Res<String> {
    let root = state.node().await?.add_loopback().map_err(plain)?;
    Ok(hex::encode(root))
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

/// Longest voice recording held in memory to send.
const MAX_VOICE: u64 = 64 * 1024 * 1024;

/// Longest clipboard-pasted file held in memory to send.
const MAX_PASTE: u64 = 64 * 1024 * 1024;

/// What `send_files` has made of one file: a photo it drew again, or the file as it is.
enum Ready {
    Photo(photos::Photo),
    File(veasna_core::files::SealedFile),
}

/// Sends a file the person picked in the open dialog, with optional caption and reply target.
/// Any size: it is read, encrypted and stored one 32 MiB part at a time (PROTOCOL §5.3), never all
/// in memory.
#[tauri::command]
async fn send_file(
    state: State<'_, App>,
    root_hex: String,
    path: String,
    caption: Option<String>,
    reply_to: Option<i64>,
) -> Res<Message> {
    let path = PathBuf::from(path);
    let meta = std::fs::metadata(&path).map_err(|_| "That file can't be opened.".to_string())?;
    if !meta.is_file() {
        return Err("Pick a file, not a folder.".into());
    }
    let root = root_of(&root_hex)?;
    let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mime = mime_of(&name);
    let node = state.node().await?;
    let n2 = node.clone();
    let sealed = tauri::async_runtime::spawn_blocking(move || {
        let mut f = std::fs::File::open(&path).map_err(|_| "That file can't be opened.".to_string())?;
        veasna_core::files::seal_file(
            &mut f,
            meta.len(),
            |sha, data| n2.core().store_own_blob(sha, data, now()),
            |_, _| {},
        )
        .map_err(|e| match e {
            veasna_core::Error::Invalid(w) if w.contains("read") => "That file can't be read.".to_string(),
            e => plain(e),
        })
    })
    .await
    .map_err(|_| "That file can't be read.".to_string())??;
    let m = node
        .core()
        .send_sealed_file_with_caption(&root, sealed, &name, mime, caption.as_deref(), reply_to, now())
        .map_err(plain)?;
    node.kick();
    Ok(m)
}

/// Sends one or more files (e.g. a multi-photo album) with an optional caption on the first item.
/// Any size: each file is read, encrypted and stored one 32 MiB part at a time (PROTOCOL §5.3).
/// A picture that `as_file` leaves false goes as a photo, drawn again and smaller (`photos.rs`).
#[tauri::command]
async fn send_files(
    state: State<'_, App>,
    root_hex: String,
    paths: Vec<String>,
    as_file: Vec<bool>,
    caption: Option<String>,
    reply_to: Option<i64>,
) -> Res<Vec<Message>> {
    if paths.is_empty() {
        return Err("Pick at least one file.".into());
    }
    if paths.len() > veasna_core::albums::ALBUM_MAX {
        return Err("Send at most 10 files at once.".into());
    }
    let to = root_of(&root_hex)?;
    let mut items = Vec::with_capacity(paths.len());
    for raw in paths {
        let path = PathBuf::from(raw);
        let meta = std::fs::metadata(&path).map_err(|_| "One of those files can't be opened.".to_string())?;
        if !meta.is_file() {
            return Err("Pick files, not folders.".into());
        }
        let name = path.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
        let mime = mime_of(&name);
        items.push((path, meta.len(), name, mime));
    }
    let node = state.node().await?;
    let mut sent = Vec::with_capacity(items.len());
    let base_ms = now();
    for (i, (path, len, name, mime)) in items.into_iter().enumerate() {
        let cap = if i == 0 { caption.as_deref() } else { None };
        let rep = if i == 0 { reply_to } else { None };
        tracing::debug!("send_files[{i}]: {name} ({len} bytes, {mime})");
        // A photo goes as a smaller copy without its tags, unless the person asked for the file.
        let keep_file = as_file.get(i).copied().unwrap_or(false);
        let n2 = node.clone();
        let ready = tauri::async_runtime::spawn_blocking(move || {
            if let Some(photo) = photos::from_file(&path, len, mime, keep_file) {
                return Ok::<_, String>(Ready::Photo(photo));
            }
            let mut f =
                std::fs::File::open(&path).map_err(|_| "One of those files can't be opened.".to_string())?;
            let sealed = veasna_core::files::seal_file(
                &mut f,
                len,
                |sha, data| n2.core().store_own_blob(sha, data, now()),
                |_, _| {},
            )
            .map_err(|e| match e {
                veasna_core::Error::Invalid(w) if w.contains("read") => {
                    "One of those files can't be read.".to_string()
                }
                e => plain(e),
            })?;
            Ok(Ready::File(sealed))
        })
        .await
        .map_err(|_| "One of those files can't be read.".to_string())??;
        if let Ready::Photo(photo) = &ready {
            tracing::debug!(
                "send_files[{i}]: goes as a photo, {}×{}, {} bytes",
                photo.width,
                photo.height,
                photo.bytes.len()
            );
        }
        let res = match ready {
            Ready::Photo(photo) => {
                let name = photos::name_for(&name, &photo);
                let meta = FileMeta {
                    caption: cap,
                    reply_to: rep,
                    preview: photo.preview(),
                    ..FileMeta::named(&name, photo.mime)
                };
                node.core().send_media(&to, &photo.bytes, meta, base_ms + i as i64)
            }
            Ready::File(sealed) => node.core().send_sealed_file_with_caption(
                &to,
                sealed,
                &name,
                mime,
                cap,
                rep,
                base_ms + i as i64,
            ),
        };
        let due_n = node.core().due(now()).map(|d| d.len());
        tracing::debug!(
            "send_files[{i}] done: ok={} err={:?} due={due_n:?}",
            res.is_ok(),
            res.as_ref().err()
        );
        let m = res.map_err(plain)?;
        sent.push(m);
    }
    node.kick();
    tracing::debug!("send_files: kicked node");
    Ok(sent)
}

/// Sends a file from raw base64 bytes (e.g. a screenshot pasted from the clipboard).
#[tauri::command]
#[expect(clippy::too_many_arguments, reason = "a command: one parameter per field of the window's call")]
async fn send_file_bytes(
    state: State<'_, App>,
    root_hex: String,
    data_b64: String,
    file_name: String,
    mime_type: String,
    as_file: Option<bool>,
    caption: Option<String>,
    reply_to: Option<i64>,
) -> Res<Message> {
    use base64::Engine;
    let bytes = zeroize::Zeroizing::new(
        base64::engine::general_purpose::STANDARD
            .decode(data_b64.as_bytes())
            .map_err(|_| "Could not read the pasted image or file.".to_string())?,
    );
    if bytes.is_empty() {
        return Err("That file is empty.".into());
    }
    if bytes.len() as u64 > MAX_PASTE {
        return Err("That pasted file is bigger than 64 MB.".into());
    }
    let name = if file_name.trim().is_empty() { "pasted-image.png".into() } else { file_name };
    let mime = if mime_type.trim().is_empty() { mime_of(&name).to_string() } else { mime_type };
    // A photo goes as a smaller copy without its tags, unless the person asked for the file.
    let (bytes, name, mime, preview) = match photos::from_bytes(&bytes, &mime, as_file.unwrap_or(false)) {
        Some(photo) => {
            let name = photos::name_for(&name, &photo);
            let (mime, preview) = (photo.mime.to_string(), photo.preview());
            (zeroize::Zeroizing::new(photo.bytes), name, mime, preview)
        }
        None => (bytes, name, mime, Default::default()),
    };
    let node = state.node().await?;
    let meta = FileMeta { caption: caption.as_deref(), reply_to, preview, ..FileMeta::named(&name, &mime) };
    let m = node.core().send_media(&root_of(&root_hex)?, &bytes, meta, now()).map_err(plain)?;
    node.kick();
    Ok(m)
}

/// Metadata and optional thumbnail for a local file staged in the composer tray.
#[derive(Clone, Debug, Serialize)]
struct StagedFileInfo {
    path: String,
    name: String,
    size: u64,
    mime_type: String,
    thumb_url: Option<String>,
    /// A picture the app sends as a photo (drawn again, smaller) unless the person asks for the file.
    photo: bool,
    /// A video the app makes smaller before sending, unless the person asks for the file.
    video: bool,
}

#[tauri::command]
async fn file_info_preview(path: String) -> Res<StagedFileInfo> {
    let pb = PathBuf::from(&path);
    let meta = std::fs::metadata(&pb).map_err(|_| "That file can't be opened.".to_string())?;
    if !meta.is_file() {
        return Err("Pick a file, not a folder.".into());
    }
    let size = meta.len();
    let name = pb.file_name().map(|n| n.to_string_lossy().into_owned()).unwrap_or_default();
    let mime = mime_of(&name);
    let thumb_url = if mime.starts_with("image/") && size <= 16 * 1024 * 1024 {
        let pb_clone = pb.clone();
        let mime_owned = mime.to_string();
        tokio::task::spawn_blocking(move || {
            let bytes = std::fs::read(&pb_clone).ok()?;
            let key = format!("staged:{}:{size}", pb_clone.to_string_lossy());
            Some(pictures::make(&key, 128, &mime_owned, &bytes))
        })
        .await
        .ok()
        .flatten()
    } else {
        None
    };
    let photo = photos::is_photo(mime) && size <= photos::MAX_INPUT;
    let video = mime.starts_with("video/");
    Ok(StagedFileInfo { path, name, size, mime_type: mime.to_string(), thumb_url, photo, video })
}

/// Mutes a chat (a contact's root or a group's id) until `until_ms`, or unmutes it (`None`).
/// The account's other devices follow (PROTOCOL §7.1.2).
#[tauri::command]
async fn set_mute(state: State<'_, App>, root_hex: String, until_ms: Option<i64>) -> Res<()> {
    let node = state.node().await?;
    let chat = root_of(&root_hex)?;
    node.core().set_mute(&chat, until_ms, now()).map_err(plain)?;
    node.kick();
    Ok(())
}

#[tauri::command]
async fn wallpaper(state: State<'_, App>, root_hex: String, value: Option<String>) -> Res<String> {
    let node = state.node().await?;
    let chat = root_of(&root_hex)?;
    let mut core = node.core();
    if let Some(v) = value {
        core.set_wallpaper(&chat, &v, now()).map_err(plain)?;
    }
    core.wallpaper(&chat).map_err(plain)
}

#[tauri::command]
async fn pin_message(state: State<'_, App>, root_hex: String, message_id: i64) -> Res<()> {
    let node = state.node().await?;
    node.core().pin_message(&root_of(&root_hex)?, message_id, now()).map_err(plain)
}

#[tauri::command]
async fn unpin_message(state: State<'_, App>, root_hex: String, message_id: i64) -> Res<()> {
    let node = state.node().await?;
    node.core().unpin_message(&root_of(&root_hex)?, message_id).map_err(plain)
}

#[tauri::command]
async fn pinned_messages(state: State<'_, App>, root_hex: String) -> Res<Vec<Message>> {
    let node = state.node().await?;
    node.core().pinned_messages(&root_of(&root_hex)?).map_err(plain)
}

#[tauri::command]
async fn cancel_transfer(state: State<'_, App>, sha256_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.cancel_transfer(&sha256_hex);
    Ok(())
}

#[tauri::command]
async fn resume_transfer(state: State<'_, App>, sha256_hex: String) -> Res<()> {
    let node = state.node().await?;
    node.resume_transfer(&sha256_hex);
    Ok(())
}

/// This build's version, 0.0.N: N counts the merges to main (scripts/version.sh). A copy built
/// from a working tree without stamping says 0.0.0.
#[tauri::command]
fn app_version(app: AppHandle) -> String {
    app.package_info().version.to_string()
}

#[tauri::command]
async fn open_url(url: String) -> Res<()> {
    links::open_external(&url)
}

/// Opens a file the person saved from a chat, with the system's default app for it. Any other
/// path is refused, so the window can't open just anything on this computer.
#[tauri::command]
async fn open_path(state: State<'_, App>, path: String) -> Res<()> {
    let path = PathBuf::from(path);
    if !state.saved.has(&path) {
        return Err("Only a file you saved from a chat can be opened here.".into());
    }
    let meta = std::fs::metadata(&path).map_err(|_| "That file isn't there any more.".to_string())?;
    if !meta.is_file() {
        return Err("That isn't a file.".into());
    }
    open_with_system(&path)
}

/// Opens a file with the app the system uses for its kind.
fn open_with_system(path: &Path) -> Res<()> {
    #[cfg(target_os = "macos")]
    let status = std::process::Command::new("open").arg(path).status();
    #[cfg(target_os = "windows")]
    let status =
        std::process::Command::new("rundll32").args(["url.dll,FileProtocolHandler"]).arg(path).status();
    #[cfg(all(unix, not(target_os = "macos")))]
    let status = std::process::Command::new("xdg-open").arg(path).status();
    match status {
        Ok(st) if st.success() => Ok(()),
        _ => Err("Could not open that file.".into()),
    }
}

/// The name a received file gets on disk: its own, without folders or odd characters.
fn disk_name(name: &str) -> String {
    let base = Path::new(name).file_name().and_then(|n| n.to_str()).unwrap_or("");
    let clean: String = base
        .chars()
        .map(|c| {
            if c.is_control() || matches!(c, '/' | '\\' | ':' | '*' | '?' | '"' | '<' | '>' | '|') {
                '_'
            } else {
                c
            }
        })
        .collect();
    let clean = clean.trim().trim_start_matches('.').to_string();
    if clean.is_empty() { "file".into() } else { clean }
}

/// Opens a file from a chat with the system's own app (veasna-desktop #44): a copy goes to the
/// app's "opened" folder, marked as a download the way a saved file is.
#[tauri::command]
async fn open_file(app: AppHandle, state: State<'_, App>, message_id: i64) -> Res<()> {
    let node = state.node().await?;
    let name = node.core().message(message_id).map_err(plain)?.and_then(|m| m.file).map(|f| f.file_name);
    let Some(name) = name else { return Err("That file isn't here.".into()) };
    let plan = node.core().file_plan(message_id).map_err(plain)?;
    let dir =
        app.path().app_cache_dir().map_err(|e| e.to_string())?.join("opened").join(message_id.to_string());
    let path = dir.join(disk_name(&name));
    let out_path = path.clone();
    tauri::async_runtime::spawn_blocking(move || {
        std::fs::create_dir_all(&dir).map_err(|_| "Could not open that file.".to_string())?;
        let mut out =
            std::fs::File::create(&out_path).map_err(|_| "Could not open that file.".to_string())?;
        veasna_core::files::open_file(&plan, |sha| node.core().blob(sha), &mut out).map_err(|e| {
            let _ = std::fs::remove_file(&out_path);
            match e {
                veasna_core::Error::Invalid(w) if w.contains("arrived") => {
                    "That file hasn't arrived yet.".to_string()
                }
                e => plain(e),
            }
        })?;
        drop(out);
        saved::mark_downloaded(&out_path);
        Ok::<_, String>(())
    })
    .await
    .map_err(|_| "Could not open that file.".to_string())??;
    state.saved.add(&path);
    open_with_system(&path)
}

/// A link's card. With `automatic` on, only a site on the app's built-in list is asked, and
/// `None` means "wait for Preview" (src-tauri/src/links.rs).
#[tauri::command]
async fn fetch_link_preview(url: String, automatic: bool) -> Res<Option<links::LinkPreview>> {
    links::fetch_preview(&url, automatic).await
}

/// Saves a received (or sent) file where the person chose in the save dialog.
#[tauri::command]
async fn save_file(state: State<'_, App>, message_id: i64, path: String) -> Res<()> {
    let node = state.node().await?;
    let plan = node.core().file_plan(message_id).map_err(plain)?;
    let target = PathBuf::from(&path);
    // A part at a time, straight to disk (§5.3).
    tauri::async_runtime::spawn_blocking(move || {
        let mut out = std::fs::File::create(&path)
            .map_err(|_| "Could not save the file there. Pick another folder.".to_string())?;
        veasna_core::files::open_file(&plan, |sha| node.core().blob(sha), &mut out).map_err(|e| {
            let _ = std::fs::remove_file(&path);
            match e {
                veasna_core::Error::Invalid(w) if w.contains("arrived") => {
                    "That file hasn't arrived yet.".to_string()
                }
                veasna_core::Error::Invalid(w) if w.contains("written") => {
                    "Could not save the file there. Pick another folder.".to_string()
                }
                e => plain(e),
            }
        })?;
        drop(out);
        // It came from someone else: the system checks it the way it checks a download.
        saved::mark_downloaded(Path::new(&path));
        Ok::<_, String>(())
    })
    .await
    .map_err(|_| "Could not save the file there. Pick another folder.".to_string())??;
    state.saved.add(&target);
    Ok(())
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
        "m4v" => "video/x-m4v",
        "webm" => "video/webm",
        _ => "application/octet-stream",
    }
}

/// A received picture, as a data URL for the chat (pictures up to 8 MB).
#[tauri::command]
async fn picture(state: State<'_, App>, message_id: i64, side: Option<u32>) -> Res<Option<String>> {
    let node = state.node().await?;
    // The core's lock is held only here, never across the decode below.
    let found = {
        let c = node.core();
        let Some(m) = c.message(message_id).map_err(plain)? else {
            return Ok(None);
        };
        let Some(f) = m.file else { return Ok(None) };
        let shown = ["image/jpeg", "image/png", "image/gif", "image/webp"];
        if !f.available || f.size > 8 * 1024 * 1024 || !shown.contains(&f.mime_type.as_str()) {
            return Ok(None);
        }
        // At the size shown, kept by the file's hash: the same picture is opened and decoded once.
        if let Some(url) = side.and_then(|side| pictures::kept(&f.sha256_hex, side)) {
            return Ok(Some(url));
        }
        let bytes = c.file_bytes(message_id).map_err(plain)?;
        (f.sha256_hex, f.mime_type, bytes)
    };
    let (sha, mime, bytes) = found;
    if let Some(side) = side {
        let url = tauri::async_runtime::spawn_blocking(move || pictures::make(&sha, side, &mime, &bytes))
            .await
            .map_err(|_| "Could not show the picture.".to_string())?;
        return Ok(Some(url));
    }
    use base64::Engine;
    Ok(Some(format!("data:{};base64,{}", mime, base64::engine::general_purpose::STANDARD.encode(&*bytes))))
}

/// Sends a voice message recorded in the window. `audio_b64`: the recording; `levels`: loudness
/// measured while recording, which the engine turns into the waveform (PROTOCOL §5.1).
#[tauri::command]
async fn send_voice(
    state: State<'_, App>,
    root_hex: String,
    audio_b64: String,
    mime_type: String,
    duration_ms: u64,
    levels: Vec<f32>,
) -> Res<Message> {
    use base64::Engine;
    if audio_b64.len() as u64 > MAX_VOICE / 3 * 4 + 4 {
        return Err("That recording is too long to send.".into());
    }
    let bytes = zeroize::Zeroizing::new(
        base64::engine::general_purpose::STANDARD
            .decode(audio_b64.as_bytes())
            .map_err(|_| "The recording couldn't be read.".to_string())?,
    );
    if duration_ms < 1_000 {
        return Err("Record a little longer: a voice message needs at least 1 second.".into());
    }
    // Only the audio type itself, never anything the webview adds that we don't know.
    let mime = match mime_type.split(';').next().unwrap_or("").trim() {
        m @ ("audio/mp4" | "audio/webm" | "audio/ogg" | "audio/aac" | "audio/mpeg" | "audio/wav") => {
            m.to_string()
        }
        _ => return Err("This recording format can't be sent.".into()),
    };
    let wave = veasna_core::resample_waveform(&levels);
    let node = state.node().await?;
    let m = node
        .core()
        .send_voice(&root_of(&root_hex)?, &bytes, &mime, duration_ms, &wave, now())
        .map_err(plain)?;
    node.kick();
    Ok(m)
}

/// A voice message or other audio file, as a data URL for the player (up to 16 MB).
#[tauri::command]
async fn audio(state: State<'_, App>, message_id: i64) -> Res<Option<String>> {
    let node = state.node().await?;
    let c = node.core();
    let Some(m) = c.message(message_id).map_err(plain)? else {
        return Ok(None);
    };
    let Some(f) = m.file else { return Ok(None) };
    if !f.available || f.size > 16 * 1024 * 1024 || !f.mime_type.starts_with("audio/") {
        return Ok(None);
    }
    let bytes = c.file_bytes(message_id).map_err(plain)?;
    use base64::Engine;
    let mime: String =
        f.mime_type.chars().filter(|c| c.is_ascii_alphanumeric() || "/-+.".contains(*c)).collect();
    Ok(Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&*bytes))))
}

/// Call when a contact's voice message starts playing (PROTOCOL §5.1).
#[tauri::command]
async fn mark_played(state: State<'_, App>, root_hex: String, message_id: i64) -> Res<()> {
    let node = state.node().await?;
    if node.core().mark_played(&root_of(&root_hex)?, message_id, now()).map_err(plain)? {
        node.kick();
    }
    Ok(())
}

/// Marks a chat read while it is on screen and the window is visible: the contact's app shows
/// ✓✓ on their messages (PROTOCOL §4.5).
#[tauri::command]
async fn mark_read(state: State<'_, App>, root_hex: String) -> Res<()> {
    let node = state.node().await?;
    if node.core().mark_read(&root_of(&root_hex)?, now()).map_err(plain)? {
        node.kick();
    }
    Ok(())
}

/// Sends a message on to other contacts: its text, or its file once it is on this computer.
#[tauri::command]
async fn forward(state: State<'_, App>, message_id: i64, to: Vec<String>) -> Res<usize> {
    if to.is_empty() {
        return Err("Pick at least one contact.".into());
    }
    let node = state.node().await?;
    let mut c = node.core();
    let m = c.message(message_id).map_err(plain)?.ok_or("That message is gone.")?;
    if m.deleted {
        return Err("That message was deleted.".into());
    }
    if m.file.as_ref().is_some_and(|f| !f.available) {
        return Err("The file hasn't arrived yet, so it can't be sent on.".into());
    }
    let mut sent = 0;
    for r in &to {
        let root = root_of(r)?;
        if m.file.is_some() {
            // The same blobs and key: no second copy of a big file (§5).
            c.forward_file(message_id, &root, now()).map_err(plain)?;
        } else {
            c.send_text(&root, &m.text, None, now()).map_err(plain)?;
        }
        sent += 1;
    }
    drop(c);
    node.kick();
    Ok(sent)
}

// ---------------------------------------------------------------------------------------------
// Online, away and last seen (PROTOCOL §9.8)

/// How a contact is: `online`, `away`, `offline` or `recently` (unknown or hidden).
#[derive(serde::Serialize)]
#[serde(rename_all = "camelCase")]
struct StatusView {
    root_hex: String,
    state: &'static str,
    /// When they were last online (ms), 0 when unknown.
    last_seen_ms: u64,
}

/// How these contacts are, for the people on screen: their relays are asked at most once a
/// minute each.
#[tauri::command]
async fn contact_statuses(state: State<'_, App>, roots_hex: Vec<String>) -> Res<Vec<StatusView>> {
    use veasna_proto::mailbox::PersonState;
    let node = state.node().await?;
    let roots = roots_hex.iter().map(|r| root_of(r)).collect::<Res<Vec<_>>>()?;
    Ok(node
        .contact_statuses(&roots)
        .await
        .into_iter()
        .map(|(root, s)| StatusView {
            root_hex: hex::encode(root),
            state: match s.state {
                PersonState::Online => "online",
                PersonState::Away => "away",
                PersonState::Offline => "offline",
                PersonState::Recently => "recently",
            },
            last_seen_ms: s.last_seen_ms,
        })
        .collect())
}

/// Who may see your online status: `everybody`, `contacts` or `nobody`.
#[tauri::command]
async fn status_visibility(state: State<'_, App>) -> Res<String> {
    use veasna_core::status::Visibility;
    let node = state.node().await?;
    let v = node.core().status_visibility().map_err(plain)?;
    Ok(match v {
        Visibility::Everybody => "everybody",
        Visibility::Contacts => "contacts",
        Visibility::Nobody => "nobody",
    }
    .into())
}

/// Sets who may see your online status; your relays learn it at once.
#[tauri::command]
async fn set_status_visibility(state: State<'_, App>, who: String) -> Res<()> {
    let node = state.node().await?;
    node.core().set_status_visibility(veasna_core::status::Visibility::parse(&who)).map_err(plain)?;
    node.forget_statuses();
    node.restart_mailboxes();
    Ok(())
}

// ---------------------------------------------------------------------------------------------
// Profiles, badges and reputation (PROTOCOL §4.6, §2.6, §2.7)

/// A contact's profile view, or your own with an empty `root_hex`.
#[tauri::command]
async fn person(state: State<'_, App>, root_hex: String) -> Res<veasna_core::Person> {
    let node = state.node().await?;
    let c = node.core();
    let root = if root_hex.is_empty() { c.root() } else { root_of(&root_hex)? };
    c.person(&root, now()).map_err(plain)
}

/// Asks a relay for the person's latest reputation and badges, then returns the profile view.
/// Without a relay the stored view comes back.
#[tauri::command]
async fn refresh_person(state: State<'_, App>, root_hex: String) -> Res<veasna_core::Person> {
    let node = state.node().await?;
    let root = if root_hex.is_empty() { node.core().root() } else { root_of(&root_hex)? };
    if let Err(e) = node.refresh_reputation(&root).await {
        tracing::debug!("reputation: {e}");
    }
    node.core().person(&root, now()).map_err(plain)
}

/// Relay failures for reputation actions, in plain words.
fn rep_error(e: veasna_core::net::NetError) -> String {
    use veasna_core::net::NetError as N;
    match e {
        N::Pairing(words) => words,
        N::Timeout | N::Connect(_) | N::Io(_) => {
            "Couldn't reach a relay. Check the internet connection and try again.".into()
        }
        N::Refused(why) if why.contains("no relay list") => {
            "Veasna Lite hasn't reached a relay yet. Try again in a minute.".into()
        }
        other => format!("The relay couldn't do that now: {other}."),
    }
}

/// Whether Endorse can be offered for a contact, and if not, why.
#[tauri::command]
async fn endorse_state(state: State<'_, App>, root_hex: String) -> Res<veasna_core::EndorseState> {
    let node = state.node().await?;
    let root = root_of(&root_hex)?;
    node.core().endorse_state(&root, now()).map_err(plain)
}

/// Endorses a contact with an optional reason (up to 80 characters).
#[tauri::command]
async fn endorse(state: State<'_, App>, root_hex: String, reason: String) -> Res<()> {
    let node = state.node().await?;
    let root = root_of(&root_hex)?;
    node.endorse(&root, &reason).await.map_err(rep_error)
}

/// What the relays know about you.
#[derive(Serialize)]
struct StandingView {
    score: u32,
    level: u8,
    endorsements_left: Option<u32>,
    can_endorse: bool,
    name: Option<String>,
    /// `first`, `change`, `repick` or "" (can't pick now).
    may_pick: String,
}

/// Your standing, from a relay.
#[tauri::command]
async fn rep_standing(state: State<'_, App>) -> Res<StandingView> {
    let node = state.node().await?;
    let s = node.rep_standing().await.map_err(rep_error)?;
    Ok(StandingView {
        score: s.score,
        level: s.level,
        endorsements_left: s.endorsements_left,
        can_endorse: s.can_endorse,
        name: s.name,
        may_pick: s.may_pick,
    })
}

/// Endorsements you received.
#[tauri::command]
async fn endorsements(state: State<'_, App>) -> Res<Vec<EndorsementView>> {
    let node = state.node().await?;
    let c = node.core();
    let names: std::collections::HashMap<String, String> =
        c.contacts().map_err(plain)?.into_iter().map(|k| (k.root_hex, k.name)).collect();
    Ok(c.endorsements_received()
        .map_err(plain)?
        .into_iter()
        .map(|e| EndorsementView {
            name: names.get(&e.endorser_hex).cloned().unwrap_or_default(),
            root_hex: e.endorser_hex,
            reason: e.reason,
            issued_ms: e.issued_ms,
        })
        .collect())
}

#[derive(Serialize)]
struct EndorsementView {
    root_hex: String,
    name: String,
    reason: String,
    issued_ms: i64,
}

/// Why a `@@name` can't be asked for at `level`, or "" when it can.
#[tauri::command]
fn name_problem(name: String, level: u8) -> String {
    veasna_proto::rep::name_problem(&name, level).unwrap_or_default().to_string()
}

/// Picks your `@@name`. Returns it.
#[tauri::command]
async fn pick_name(state: State<'_, App>, name: String) -> Res<String> {
    let node = state.node().await?;
    node.pick_name(&name).await.map_err(rep_error)
}

/// A `@@name` certificate and how many vouch for it.
#[derive(Serialize)]
struct NameCertView {
    name: String,
    /// Witnesses besides the registrar.
    witnesses: u32,
    /// The name may be shown.
    shown: bool,
}

/// A person's `@@name` certificate (yours with an empty `root_hex`), if it is here.
#[tauri::command]
async fn name_cert(state: State<'_, App>, root_hex: String) -> Res<Option<NameCertView>> {
    let node = state.node().await?;
    let c = node.core();
    let root = if root_hex.is_empty() { c.root() } else { root_of(&root_hex)? };
    Ok(c.name_view(&root).map_err(plain)?.map(|v| NameCertView {
        name: v.cert.name.clone(),
        witnesses: v.witnesses.iter().filter(|w| w.witness != v.cert.registrar).count() as u32,
        shown: v.shown(),
    }))
}

/// Saves a `@@name` certificate with its witnesses as a `.veasna-cert` file.
#[tauri::command]
async fn save_name_cert(state: State<'_, App>, root_hex: String, path: String) -> Res<()> {
    let file = {
        let node = state.node().await?;
        let c = node.core();
        let root = if root_hex.is_empty() { c.root() } else { root_of(&root_hex)? };
        c.name_view(&root).map_err(plain)?.ok_or("There is no name certificate here yet.")?.file()
    };
    std::fs::write(&path, file).map_err(|_| "Couldn't save the file there. Pick another folder.".to_string())
}

/// One person found in the member directory.
#[derive(Serialize)]
struct DirEntryView {
    root_hex: String,
    name: String,
    level: u8,
    level_name: String,
    display: String,
    thumb_sha: String,
    in_contacts: bool,
}

/// Searches the member directory: an exact `@@name`, or a name or display name of 3 characters
/// or more (from Trusted).
#[tauri::command]
async fn dir_search(state: State<'_, App>, q: String) -> Res<Vec<DirEntryView>> {
    let node = state.node().await?;
    let found = node.dir_search(&q).await.map_err(rep_error)?;
    let c = node.core();
    Ok(found
        .into_iter()
        .map(|e| {
            let in_contacts = root_of(&e.root).ok().is_some_and(|r| c.is_approved(&r).unwrap_or(false));
            DirEntryView {
                name: e.name.trim_start_matches("@@").to_string(),
                level_name: veasna_proto::rep::level_name(e.level).into(),
                level: e.level,
                display: e.display,
                thumb_sha: e.thumb,
                root_hex: e.root,
                in_contacts,
            }
        })
        .collect())
}

/// A directory picture as a data URL.
#[tauri::command]
async fn dir_thumb(state: State<'_, App>, sha: String) -> Res<Option<String>> {
    if sha.is_empty() {
        return Ok(None);
    }
    let node = state.node().await?;
    let Ok(bytes) = node.dir_thumb(&sha).await else { return Ok(None) };
    use base64::Engine;
    Ok(Some(format!("data:image/webp;base64,{}", base64::engine::general_purpose::STANDARD.encode(bytes))))
}

#[tauri::command]
async fn dir_settings(state: State<'_, App>) -> Res<veasna_core::DirSettings> {
    let node = state.node().await?;
    node.core().dir_settings().map_err(plain)
}

/// How you appear in the member directory. `photo`: show your profile picture there, as a
/// 128 × 128 WebP with no metadata.
#[tauri::command]
async fn set_dir_profile(
    state: State<'_, App>,
    by_display: bool,
    photo: bool,
) -> Res<veasna_core::DirSettings> {
    let node = state.node().await?;
    let thumb = if photo {
        let c = node.core();
        let (_, bytes) = c.avatar(&c.root()).map_err(plain)?.ok_or("Add a profile picture first.")?;
        avatar::thumb_webp(&bytes)?
    } else {
        Vec::new()
    };
    let s = node.core().set_dir_profile(by_display, Some(thumb), now()).map_err(plain)?;
    let n = node.clone();
    tokio::spawn(async move {
        if let Err(e) = n.rep_upkeep(false).await {
            tracing::debug!("directory profile: {e}");
        }
    });
    Ok(s)
}

/// A person's picture as a data URL (yours with an empty `root_hex`), if it is here.
#[tauri::command]
async fn avatar(state: State<'_, App>, root_hex: String) -> Res<Option<String>> {
    let node = state.node().await?;
    let c = node.core();
    let root = if root_hex.is_empty() { c.root() } else { root_of(&root_hex)? };
    let Some((mime, bytes)) = c.avatar(&root).map_err(plain)? else { return Ok(None) };
    if !["image/jpeg", "image/png", "image/webp"].contains(&mime.as_str()) {
        return Ok(None);
    }
    use base64::Engine;
    Ok(Some(format!("data:{mime};base64,{}", base64::engine::general_purpose::STANDARD.encode(&*bytes))))
}

/// Changes your name and picture. `picture`: a file to use, or empty to keep the current one;
/// `remove` takes the picture away. The picture is cut to a square and sent as a 512 × 512 JPEG
/// with no metadata (no location, no camera details).
#[tauri::command]
async fn set_profile(
    app: AppHandle,
    state: State<'_, App>,
    name: String,
    picture: String,
    remove: bool,
) -> Res<veasna_core::Person> {
    let name = check_name(&name)?;
    let change = if remove {
        veasna_core::AvatarChange::Remove
    } else if picture.is_empty() {
        veasna_core::AvatarChange::Keep
    } else {
        let bytes = std::fs::read(&picture).map_err(|_| "That picture can't be opened.".to_string())?;
        veasna_core::AvatarChange::Set { bytes: avatar::square_jpeg(&bytes)?, mime_type: "image/jpeg".into() }
    };
    let node = state.node().await?;
    let p = {
        let mut c = node.core();
        c.set_profile(&name, change, now()).map_err(plain)?;
        let fp = c.fingerprint();
        sync_profile_meta(&state, &name, &fp);
        c.person(&c.root(), now()).map_err(plain)?
    };
    node.kick();
    let _ = app.emit("core", UiEvent { kind: "profile", contact_hex: p.root_hex.clone(), id: 0 });
    Ok(p)
}

// ---------------------------------------------------------------------------------------------
// Settings

#[tauri::command]
async fn get_settings(state: State<'_, App>) -> Res<Settings> {
    Ok(Settings::load(&state.data_dir()))
}

/// Saves the network settings and restarts the device with them.
#[tauri::command]
async fn set_settings(app: AppHandle, state: State<'_, App>, settings: Settings) -> Res<()> {
    let data = state.data_dir();
    let mut s = Settings::load(&data);
    s.relays = settings.relays;
    s.mailboxes = settings.mailboxes;
    s.lan = settings.lan;
    s.check()?;
    s.save(&data)?;
    restart(&app, &state).await
}

/// Saves the notification choices (no restart needed).
#[tauri::command]
async fn set_notify(state: State<'_, App>, notify: bool, notify_text: bool) -> Res<()> {
    let data = state.data_dir();
    let mut s = Settings::load(&data);
    s.notify = notify;
    s.notify_text = notify_text;
    s.save(&data)
}

/// Stops the running device, if any, and starts it again with the current settings. Boxed: a
/// running device restarts itself when a newer relay list arrives.
fn restart<'a>(
    app: &'a AppHandle,
    state: &'a App,
) -> std::pin::Pin<Box<dyn std::future::Future<Output = Res<()>> + Send + 'a>> {
    Box::pin(async move {
        let _turn = state.lifecycle.lock().await;
        let old = state.node.lock().await.take();
        if let Some(node) = old {
            node.shutdown().await;
            drop(node);
            let data = state.data_dir();
            let (key, _) = vault::load(&data)?;
            let store = Store::open(&state.db().to_string_lossy(), &key).map_err(plain)?;
            start(app, state, Core::load(store).map_err(plain)?).await?;
        }
        Ok(())
    })
}

/// The window's answer to a command the inspect build ran there (a no-op in other builds).
#[tauri::command]
fn inspect_answer(id: u64, ok: bool, value: serde_json::Value) {
    #[cfg(feature = "inspect")]
    inspect::answer(id, ok, value);
    #[cfg(not(feature = "inspect"))]
    let _ = (id, ok, value);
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
        .plugin(tauri_plugin_notification::init())
        .setup(|app| {
            // VEASNA_DATA picks another folder (a second profile on one computer, tests).
            let data = match std::env::var_os("VEASNA_DATA") {
                Some(d) => PathBuf::from(d),
                None => app.path().app_data_dir()?,
            };
            std::fs::create_dir_all(&data)?;
            let reg = profiles::Registry::load(&data);
            #[cfg(feature = "inspect")]
            inspect::start(app.handle(), &data);
            app.manage(App {
                base_data: data,
                active_profile: std::sync::Mutex::new(reg.active),
                lifecycle: Mutex::new(()),
                node: Mutex::new(None),
                key_home: std::sync::Mutex::new(None),
                removed: std::sync::Mutex::new(None),
                pairing: std::sync::Mutex::new(None),
                link_offer: Mutex::new(None),
                nearby: std::sync::Mutex::new(None),
                saved: saved::Saved::default(),
            });
            app.manage(video::Jobs::default());
            Ok(())
        })
        .register_asynchronous_uri_scheme_protocol(media_protocol::SCHEME, media_protocol::handle)
        .invoke_handler(tauri::generate_handler![
            app_version,
            video::video_open,
            video::video_read,
            video::video_write,
            video::video_close,
            video::video_send,
            drop::drop_nearby,
            drop::drop_send,
            drop::drops,
            drop::drop_folder,
            drop::set_drop_folder,
            nearby::nearby_state,
            nearby::nearby_open,
            nearby::nearby_close,
            nearby::nearby_stop,
            nearby::nearby_stay,
            nearby::nearby_scan,
            nearby::nearby_shake,
            nearby::nearby_send,
            nearby::nearby_answer,
            nearby::nearby_add_contact,
            nearby::nearby_messages,
            relay_admin::describe_link,
            relay_admin::relay_admin_link,
            relay_admin::relay_admin_relays,
            relay_admin::relay_admin_stats,
            relay_admin::relay_admin_usage,
            relay_admin::relay_admin_name,
            relay_admin::relay_admin_audit,
            relay_admin::relay_admin_admins,
            relay_admin::relay_admin_action,
            relay_admin::relay_admin_unlink,
            status,
            groups,
            create_group,
            update_group,
            leave_group,
            claim_group_admin,
            make_group_admins,
            remove_group_admin,
            make_group_owner,
            claim_group_back,
            invite_to_group,
            group_invites,
            answer_group_invite,
            unblock_contact,
            search,
            endorse_state,
            endorse,
            rep_standing,
            endorsements,
            name_problem,
            pick_name,
            name_cert,
            save_name_cert,
            dir_search,
            dir_thumb,
            dir_settings,
            set_dir_profile,
            own_devices,
            remove_device,
            link_join,
            link_approve,
            link_decline,
            link_new_show,
            link_new_cancel,
            open_account,
            list_profiles,
            switch_profile,
            begin_add_profile,
            cancel_add_profile,
            sign_out,
            create_account,
            restore_account,
            account_words,
            save_account_words,
            confirm_backup,
            contacts,
            my_link,
            connection,
            add_contact,
            my_qr,
            scan_picture,
            pair_show,
            pair_cancel,
            pair_join,
            loopback_state,
            add_loopback,
            accept_contact,
            block_contact,
            messages,
            send_text,
            edit_text,
            delete_message,
            react,
            send_file,
            send_files,
            send_file_bytes,
            file_info_preview,
            wallpaper,
            set_mute,
            pin_message,
            unpin_message,
            pinned_messages,
            cancel_transfer,
            resume_transfer,
            open_url,
            open_path,
            fetch_link_preview,
            save_file,
            open_file,
            picture,
            send_voice,
            audio,
            mark_played,
            stickers::send_sticker,
            stickers::sticker_file,
            stickers::sticker_pack,
            stickers::make_stickers,
            stickers::sticker_cutout_available,
            stickers::publish_sticker_pack,
            stickers::my_sticker_packs,
            stickers::remove_sticker_pack,
            mark_read,
            forward,
            person,
            refresh_person,
            contact_statuses,
            status_visibility,
            set_status_visibility,
            avatar,
            set_profile,
            get_settings,
            set_notify,
            set_settings,
            inspect_answer,
        ])
        .build(tauri::generate_context!());
    let app = match result {
        Ok(app) => app,
        Err(e) => {
            eprintln!("Veasna Lite could not start: {e}");
            std::process::exit(1);
        }
    };
    let said_goodbye = std::sync::atomic::AtomicBool::new(false);
    app.run(move |app, event| {
        // PROTOCOL §9.8: say "offline" to our relays before we go (at most about 2 s), so
        // contacts see "last seen just now" instead of online for minutes.
        if let tauri::RunEvent::ExitRequested { api, code, .. } = event {
            if said_goodbye.swap(true, std::sync::atomic::Ordering::SeqCst) {
                return;
            }
            api.prevent_exit();
            let app = app.clone();
            tauri::async_runtime::spawn(async move {
                let state = app.state::<App>();
                let node = state.node.lock().await.take();
                if let Some(node) = node {
                    node.shutdown().await;
                }
                app.exit(code.unwrap_or(0));
            });
        }
    });
}

#[cfg(test)]
mod tests {
    #[test]
    fn a_received_name_stays_in_its_folder() {
        assert_eq!(super::disk_name("../../etc/passwd"), "passwd");
        assert_eq!(super::disk_name("a:b?.mp4"), "a_b_.mp4");
        assert_eq!(super::disk_name(".."), "file");
        assert_eq!(super::disk_name(".hidden"), "hidden");
        assert_eq!(super::disk_name("clip.mov"), "clip.mov");
    }

    use super::*;

    #[test]
    fn a_refused_name_says_why() {
        let why = |name| veasna_core::check_own_name(name, None).map_err(plain);
        assert_eq!(why("Dara 😀"), Err("Names can't contain emoji.".to_string()));
        assert_eq!(why("សុខ ដារ៉ា"), Ok(()));
    }

    #[test]
    fn link_check_names_every_picture() {
        let c = check_of([0, 1, 62, 63]);
        assert_eq!(c.emoji, ["🐶", "🐱", "⚓", "🎧"]);
        assert_eq!(c.names, ["dog", "cat", "anchor", "headphones"]);
    }

    #[test]
    fn notifications_hide_the_text_unless_allowed() {
        let mut m = Message {
            id: 1,
            env_id: String::new(),
            random_id: 0,
            outgoing: false,
            hlc_ms: 0,
            text: "the secret plan".into(),
            reply_to_id: None,
            edited: false,
            deleted: false,
            delivered: false,
            read: false,
            reactions: Vec::new(),
            file: None,
            voice: None,
            listened: false,
            sender_hex: String::new(),
            sender_name: String::new(),
            album_id: 0,
            sticker: None,
        };
        assert_eq!(alert_text("Dara", &m, false), ("Dara".into(), "New message".into()));
        assert_eq!(alert_text("Dara", &m, true).1, "the secret plan");
        m.file = Some(veasna_core::FileInfo {
            file_name: "plan.pdf".into(),
            mime_type: "application/pdf".into(),
            size: 1,
            sha256_hex: String::new(),
            available: false,
            multi_part: false,
            parts_here: 0,
            parts_total: 1,
            preview: None,
        });
        assert_eq!(alert_text("Dara", &m, false).1, "Sent a file");
        assert_eq!(alert_text("Dara", &m, true).1, "Sent a file: plan.pdf");
        m.voice = Some(veasna_core::VoiceInfo { duration_ms: 3_000, waveform: vec![0; 100] });
        assert_eq!(alert_text("Dara", &m, true).1, "Voice message");
        m.file = None;
        m.voice = None;
        m.text = "🔥".into();
        m.sticker = Some(veasna_core::stickers::Sticker {
            src: "builtin".into(),
            pack: "fluent3d".into(),
            id: "fire".into(),
            sha256: "0".repeat(64),
            size: 1,
            w: 512,
            h: 512,
            emoji: "🔥".into(),
            kind: "webp".into(),
            relays: vec![],
        });
        assert_eq!(alert_text("Dara", &m, true).1, "🔥 Sticker");
        assert_eq!(alert_text("Dara", &m, false).1, "Sticker");
    }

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
