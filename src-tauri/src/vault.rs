//! The database key. It lives in the system keychain (macOS Keychain, Windows Credential Manager,
//! the Secret Service on Linux). A computer without one keeps it in a file only this user can
//! read, next to the database, and the app says so in Settings.

use rand_core::{OsRng, RngCore};
use std::path::Path;
use zeroize::Zeroizing;

const SERVICE: &str = "im.veasna.lite";
const KEY_FILE: &str = "db.key";

/// Where the key was found.
#[derive(Clone, Copy, Debug, PartialEq, Eq, serde::Serialize)]
#[serde(rename_all = "snake_case")]
pub enum KeyHome {
    Keychain,
    File,
}

fn entry(data: &Path) -> Option<keyring::Entry> {
    // One key per data folder, so a second profile (tests, `--data`) never takes another's key.
    keyring::Entry::new(SERVICE, &format!("database key {}", data.display())).ok()
}

/// The key of an existing account's database.
pub fn load(data: &Path) -> Result<(Zeroizing<[u8; 32]>, KeyHome), String> {
    let mut k = Zeroizing::new([0u8; 32]);
    if let Ok(b) = std::fs::read(data.join(KEY_FILE)) {
        if b.len() != 32 {
            return Err("The key file of your account is damaged.".into());
        }
        k.copy_from_slice(&b);
        return Ok((k, KeyHome::File));
    }
    let secret = entry(data)
        .and_then(|e| e.get_secret().ok())
        .ok_or("This computer's keychain did not give back the key of your account.")?;
    let secret = Zeroizing::new(secret);
    if secret.len() != 32 {
        return Err("The key of your account in the keychain is damaged.".into());
    }
    k.copy_from_slice(&secret);
    Ok((k, KeyHome::Keychain))
}

/// Makes a key for a new account and keeps it.
pub fn create(data: &Path) -> Result<(Zeroizing<[u8; 32]>, KeyHome), String> {
    let mut k = Zeroizing::new([0u8; 32]);
    OsRng.fill_bytes(k.as_mut());
    std::fs::create_dir_all(data).map_err(|e| format!("Could not create the app folder: {e}"))?;
    if std::env::var_os("VEASNA_KEY_IN_FILE").is_none()
        && let Some(e) = entry(data)
        && e.set_secret(k.as_ref()).is_ok()
        && e.get_secret().ok().as_deref() == Some(&k[..])
    {
        return Ok((k, KeyHome::Keychain));
    }
    write_private(&data.join(KEY_FILE), k.as_ref()).map_err(|e| format!("Could not save the key: {e}"))?;
    Ok((k, KeyHome::File))
}

/// Forgets the key (when an account is removed from this computer).
pub fn forget(data: &Path) {
    let _ = std::fs::remove_file(data.join(KEY_FILE));
    if let Some(e) = entry(data) {
        let _ = e.delete_credential();
    }
}

fn write_private(path: &Path, bytes: &[u8]) -> std::io::Result<()> {
    let mut o = std::fs::OpenOptions::new();
    o.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        o.mode(0o600);
    }
    use std::io::Write;
    o.open(path)?.write_all(bytes)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_file_key_round_trips_and_is_private() {
        let dir = tempfile::tempdir().expect("dir");
        let k = Zeroizing::new([7u8; 32]);
        write_private(&dir.path().join(KEY_FILE), k.as_ref()).expect("write");
        let (got, home) = load(dir.path()).expect("load");
        assert_eq!((*got, home), (*k, KeyHome::File));
        #[cfg(unix)]
        {
            use std::os::unix::fs::PermissionsExt;
            let mode = std::fs::metadata(dir.path().join(KEY_FILE)).expect("meta").permissions().mode();
            assert_eq!(mode & 0o777, 0o600);
        }
        assert!(write_private(&dir.path().join(KEY_FILE), k.as_ref()).is_err(), "never overwritten");
    }

    #[test]
    fn a_damaged_key_file_is_refused() {
        let dir = tempfile::tempdir().expect("dir");
        std::fs::write(dir.path().join(KEY_FILE), [1u8; 5]).expect("write");
        assert!(load(dir.path()).is_err());
    }
}
