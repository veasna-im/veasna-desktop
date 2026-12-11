//! The app's own settings (`settings.json` in the app folder). Nothing secret goes here.

use serde::{Deserialize, Serialize};
use std::path::Path;
use veasna_proto::mailbox::MailboxAddr;

#[derive(Clone, Debug, PartialEq, Eq, Serialize, Deserialize)]
#[serde(default)]
pub struct Settings {
    /// Relays this device uses to be reached from outside the local network. Empty: local
    /// network and direct addresses only.
    pub relays: Vec<String>,
    /// Relays that keep messages for this account while it is offline: `URL#ENDPOINT_ID`.
    pub mailboxes: Vec<String>,
    /// Find own devices and contacts on the same network.
    pub lan: bool,
    /// The 24 words were shown and checked.
    pub backed_up: bool,
    /// Tell the computer to show new messages and contact requests while the window is in
    /// the background.
    pub notify: bool,
    /// Put the message text in those notifications (off: only who wrote).
    pub notify_text: bool,
    /// What devices linked from here are called, by signing key (hex). Only shown here.
    pub device_names: std::collections::BTreeMap<String, String>,
}

impl Default for Settings {
    fn default() -> Self {
        Self {
            relays: Vec::new(),
            mailboxes: Vec::new(),
            lan: true,
            backed_up: false,
            notify: true,
            notify_text: false,
            device_names: Default::default(),
        }
    }
}

const FILE: &str = "settings.json";

impl Settings {
    pub fn load(data: &Path) -> Self {
        std::fs::read(data.join(FILE)).ok().and_then(|b| serde_json::from_slice(&b).ok()).unwrap_or_default()
    }

    pub fn save(&self, data: &Path) -> Result<(), String> {
        let json = serde_json::to_vec_pretty(self).map_err(|e| e.to_string())?;
        let tmp = data.join("settings.json.new");
        std::fs::write(&tmp, json).map_err(|e| format!("Could not save settings: {e}"))?;
        std::fs::rename(&tmp, data.join(FILE)).map_err(|e| format!("Could not save settings: {e}"))
    }

    /// Checks addresses before they are saved, so a typo is caught where it was typed.
    pub fn check(&mut self) -> Result<(), String> {
        self.relays = self.relays.iter().map(|r| r.trim().to_string()).filter(|r| !r.is_empty()).collect();
        self.mailboxes =
            self.mailboxes.iter().map(|r| r.trim().to_string()).filter(|r| !r.is_empty()).collect();
        for r in &self.relays {
            r.parse::<iroh::RelayUrl>().map_err(|_| {
                format!("\"{r}\" is not a relay address. It looks like https://relay.example.org/")
            })?;
        }
        if self.mailboxes.len() > 2 {
            return Err("Use at most 2 relays for offline messages.".into());
        }
        for m in &self.mailboxes {
            parse_mailbox(m).ok_or_else(|| format!("\"{m}\" is not an offline-message relay. Use the address, then #, then its 64-character id."))?;
        }
        Ok(())
    }

    pub fn mailbox_addrs(&self) -> Vec<MailboxAddr> {
        self.mailboxes.iter().filter_map(|m| parse_mailbox(m)).collect()
    }
}

fn parse_mailbox(s: &str) -> Option<MailboxAddr> {
    let (url, id) = s.trim().split_once('#')?;
    url.parse::<iroh::RelayUrl>().ok()?;
    let id = id.trim().to_ascii_lowercase();
    if id.len() != 64 || !id.bytes().all(|b| b.is_ascii_hexdigit()) {
        return None;
    }
    Some(MailboxAddr { relay_url: url.to_string(), endpoint_id_hex: id })
}

/// The system's name, for the device name contacts see in delivery details.
pub fn os_name() -> &'static str {
    match std::env::consts::OS {
        "macos" => "macOS",
        "windows" => "Windows",
        "linux" => "Linux",
        other => other,
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn settings_round_trip_and_check_addresses() {
        let dir = tempfile::tempdir().expect("dir");
        assert_eq!(Settings::load(dir.path()), Settings::default(), "missing file: defaults");
        let mut s = Settings {
            relays: vec![" https://relay.example.org/ ".into(), "".into()],
            mailboxes: vec![format!("https://relay.example.org/#{}", "AB".repeat(32))],
            ..Settings::default()
        };
        s.check().expect("valid");
        assert_eq!(s.relays, vec!["https://relay.example.org/"]);
        assert_eq!(s.mailbox_addrs()[0].endpoint_id_hex, "ab".repeat(32));
        s.save(dir.path()).expect("save");
        assert_eq!(Settings::load(dir.path()), s);

        let mut bad = Settings { relays: vec!["not a url".into()], ..Settings::default() };
        assert!(bad.check().is_err());
        let mut bad =
            Settings { mailboxes: vec!["https://relay.example.org/#1234".into()], ..Settings::default() };
        assert!(bad.check().is_err());
    }
}
