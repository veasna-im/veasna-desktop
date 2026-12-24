//! Relays you run (PROTOCOL §9.7): link one with the invite its host printed, then read its
//! stats and each account's mail usage and run its maintenance actions. A relay never shows mail
//! content, senders or contact passes.

use crate::{App, Res};
use serde::Serialize;
use tauri::State;
use veasna_core::net::NetError;
use veasna_core::relay_admin::LinkedRelay;
use veasna_proto::relay_admin::{AdminInfo, AdminStats, AuditEntry, Blocks, StatsSample, UsageRow};

fn words(e: NetError) -> String {
    match e {
        NetError::Timeout | NetError::Connect(_) | NetError::Io(_) | NetError::Bind(_) => {
            "Couldn't reach the relay. Check the internet connection and that the relay is running.".into()
        }
        NetError::Refused(w) | NetError::Pairing(w) => w,
        NetError::Protocol(_) => {
            "The relay answered something this app can't read. Update the app or the relay.".into()
        }
        NetError::Removed => "This computer was removed from your account.".into(),
        NetError::Cancelled => "Transfer cancelled.".into(),
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct LinkedView {
    relay_url: String,
    relay_id_hex: String,
    label: String,
    added_ms: i64,
    version: String,
}

impl From<LinkedRelay> for LinkedView {
    fn from(r: LinkedRelay) -> Self {
        Self {
            relay_url: r.relay_url,
            relay_id_hex: hex::encode(r.relay_id),
            label: r.label,
            added_ms: r.added_ms,
            version: r.version,
        }
    }
}

#[derive(Clone, Debug, Serialize)]
pub struct StatsView {
    stats: AdminStats,
    history: Vec<StatsSample>,
}

#[derive(Clone, Debug, Serialize)]
pub struct UsageView {
    #[serde(flatten)]
    row: UsageRow,
    me: bool,
    contact_name: String,
    at_name: String,
}

#[derive(Clone, Debug, Serialize)]
pub struct UsagePage {
    total: u64,
    rows: Vec<UsageView>,
}

#[derive(Clone, Debug, Serialize)]
pub struct AdminsView {
    admins: Vec<AdminInfo>,
    blocks: Blocks,
}

#[derive(Clone, Debug, Serialize)]
pub struct ActionDone {
    changed: u64,
    bytes: u64,
    invite: String,
}

/// What a pasted or scanned link is, for the Add box (PROTOCOL §3.6). Never acts on it.
#[derive(Clone, Debug, Serialize)]
pub struct LinkInfo {
    /// "contact", "relay_admin", "device_link", "invalid" or "unknown".
    kind: &'static str,
    /// The person's name, or the relay's host.
    name: String,
    fingerprint: String,
    /// The relay's URL (relay admin), to open it when it is already linked.
    target: String,
    /// Already a contact / relay already linked here.
    known: bool,
    /// The card is this account's own.
    is_self: bool,
    error: String,
}

#[tauri::command]
pub async fn describe_link(state: State<'_, App>, text: String) -> Res<LinkInfo> {
    use veasna_proto::links::{LinkKind, link_kind};
    let t = text.trim();
    let info = |kind: &'static str| LinkInfo {
        kind,
        name: String::new(),
        fingerprint: String::new(),
        target: String::new(),
        known: false,
        is_self: false,
        error: String::new(),
    };
    Ok(match link_kind(t) {
        LinkKind::Unknown => info("unknown"),
        LinkKind::DeviceLink => info("device_link"),
        LinkKind::Contact => match veasna_proto::card::parse_link(t, crate::now()) {
            Ok(card) => {
                let node = state.node().await?;
                let c = node.core();
                let root = hex::encode(card.root_pub);
                LinkInfo {
                    name: card.name.clone(),
                    fingerprint: veasna_proto::identity::identity_fingerprint(&card.root_pub),
                    known: c.contacts().unwrap_or_default().iter().any(|x| x.root_hex == root),
                    is_self: card.root_pub == c.root(),
                    ..info("contact")
                }
            }
            Err(_) => LinkInfo {
                error: "This contact link can't be read. It may be cut off or too old. Ask for a new one."
                    .into(),
                ..info("invalid")
            },
        },
        LinkKind::RelayAdmin => match veasna_proto::relay_admin::parse_admin_link(t) {
            Ok(l) => {
                let node = state.node().await?;
                let known = matches!(node.core().linked_relay(&l.relay_url), Ok(Some(_)));
                let host = l
                    .relay_url
                    .split("://")
                    .nth(1)
                    .and_then(|r| r.split('/').next())
                    .map(str::to_string)
                    .unwrap_or_else(|| l.relay_url.clone());
                LinkInfo { name: host, target: l.relay_url, known, ..info("relay_admin") }
            }
            Err(_) => LinkInfo {
                error: "This relay invite can't be read. Make a new one on the relay.".into(),
                ..info("invalid")
            },
        },
    })
}

/// Links a relay you run with the link (or QR code text) `veasna-relay admin invite` printed.
#[tauri::command]
pub async fn relay_admin_link(state: State<'_, App>, link: String) -> Res<LinkedView> {
    let node = state.node().await?;
    let label = format!("Veasna Lite on {}", crate::settings::os_name());
    Ok(node.relay_admin_link(&link, &label).await.map_err(words)?.into())
}

#[tauri::command]
pub async fn relay_admin_relays(state: State<'_, App>) -> Res<Vec<LinkedView>> {
    let node = state.node().await?;
    Ok(node.relay_admin_relays().into_iter().map(Into::into).collect())
}

/// `history`: "none", "day" (per minute) or "month" (per hour).
#[tauri::command]
pub async fn relay_admin_stats(state: State<'_, App>, relay: String, history: String) -> Res<StatsView> {
    let node = state.node().await?;
    let (stats, history) = node.relay_admin_stats(&relay, &history).await.map_err(words)?;
    Ok(StatsView { stats, history })
}

#[tauri::command]
pub async fn relay_admin_usage(
    state: State<'_, App>,
    relay: String,
    sort: String,
    offset: u32,
    limit: u32,
) -> Res<UsagePage> {
    let node = state.node().await?;
    let (total, rows) = node.relay_admin_usage(&relay, &sort, offset, limit).await.map_err(words)?;
    let roots: Vec<String> = rows.iter().map(|r| r.root.clone()).collect();
    let known = node.core().known_as(&roots);
    Ok(UsagePage {
        total,
        rows: rows
            .into_iter()
            .zip(known)
            .map(|(row, k)| UsageView { row, me: k.me, contact_name: k.contact, at_name: k.at_name })
            .collect(),
    })
}

/// An account's public `@@name` (without `@@`), asked of the relays that keep names; empty if none.
#[tauri::command]
pub async fn relay_admin_name(state: State<'_, App>, root: String) -> Res<String> {
    let node = state.node().await?;
    let mut key = [0u8; 32];
    hex::decode_to_slice(root.trim(), &mut key).map_err(|_| "That isn't an account key.".to_string())?;
    Ok(node.relay_admin_name(&key).await.unwrap_or_default().trim_start_matches("@@").to_string())
}

#[tauri::command]
pub async fn relay_admin_audit(state: State<'_, App>, relay: String, limit: u32) -> Res<Vec<AuditEntry>> {
    let node = state.node().await?;
    node.relay_admin_audit(&relay, limit, None).await.map_err(words)
}

#[tauri::command]
pub async fn relay_admin_admins(state: State<'_, App>, relay: String) -> Res<AdminsView> {
    let node = state.node().await?;
    let (admins, blocks) = node.relay_admin_admins(&relay).await.map_err(words)?;
    Ok(AdminsView { admins, blocks })
}

#[tauri::command]
pub async fn relay_admin_action(
    state: State<'_, App>,
    relay: String,
    action: String,
    target: String,
    label: String,
) -> Res<ActionDone> {
    let node = state.node().await?;
    let d = node.relay_admin_action(&relay, &action, &target, &label).await.map_err(words)?;
    Ok(ActionDone { changed: d.changed, bytes: d.bytes, invite: d.invite })
}

/// Unlinks a relay: it revokes this computer (when it can be reached), and the app forgets it.
#[tauri::command]
pub async fn relay_admin_unlink(state: State<'_, App>, relay: String) -> Res<()> {
    let node = state.node().await?;
    node.relay_admin_unlink(&relay).await.map_err(words)
}
