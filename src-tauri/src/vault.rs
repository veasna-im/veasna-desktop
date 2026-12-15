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
        && !key_in_file(data)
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

// ------------------------------------------------------------ inspect build: where the key lives

/// The inspect build (`--features inspect`) can keep the key in `db.key` instead of the keychain,
/// so a rebuilt inspect app (a new signature) never stops at the keychain's "Allow" prompt. This
/// marker in the data folder turns it on. Release builds never read it.
#[cfg(feature = "inspect")]
const IN_FILE_MARKER: &str = "inspect-key-in-file";

#[cfg(feature = "inspect")]
fn key_in_file(data: &Path) -> bool {
    data.join(IN_FILE_MARKER).exists()
}

#[cfg(not(feature = "inspect"))]
fn key_in_file(_data: &Path) -> bool {
    false
}

/// The inspect build's key setting: `file` or `keychain`, and whether a key file exists.
#[cfg(feature = "inspect")]
pub fn key_store(data: &Path) -> serde_json::Value {
    serde_json::json!({
        "store": if key_in_file(data) { "file" } else { "keychain" },
        "key_file_present": data.join(KEY_FILE).exists(),
        "key_file": data.join(KEY_FILE),
    })
}

/// Moves the key to the file (`to_file`) or back to the keychain, then flips the setting. The new
/// copy is saved and read back before the old one is removed, so the account is never lost. With
/// no account yet there is nothing to move and only the setting flips. Reading or removing the
/// keychain copy may show the keychain's prompt this one time.
#[cfg(feature = "inspect")]
pub fn set_key_store(data: &Path, to_file: bool) -> Result<String, String> {
    if key_in_file(data) == to_file {
        return Ok(format!("already {}", if to_file { "file" } else { "keychain" }));
    }
    let file = data.join(KEY_FILE);
    let marker = data.join(IN_FILE_MARKER);
    std::fs::create_dir_all(data).map_err(|e| e.to_string())?;
    if to_file {
        let moved = match entry(data).map(|e| e.get_secret()) {
            Some(Ok(secret)) => {
                let secret = Zeroizing::new(secret);
                if secret.len() != 32 {
                    return Err("The keychain copy is not a key (nothing changed).".into());
                }
                match std::fs::read(&file).map(Zeroizing::new) {
                    Ok(old) if old[..] == secret[..] => {}
                    Ok(_) => return Err("A different key file is already there (nothing changed).".into()),
                    Err(_) => write_private(&file, &secret)
                        .map_err(|e| format!("Could not save the key file: {e}"))?,
                }
                if Zeroizing::new(std::fs::read(&file).map_err(|e| e.to_string())?)[..] != secret[..] {
                    return Err("The key file did not read back (nothing changed).".into());
                }
                true
            }
            Some(Err(keyring::Error::NoEntry)) | None => false,
            Some(Err(e)) => return Err(format!("Could not read the keychain (nothing changed): {e}")),
        };
        write_private(&marker, b"file\n").map_err(|e| e.to_string())?;
        let note = match entry(data).map(|e| e.delete_credential()) {
            Some(Ok(())) | Some(Err(keyring::Error::NoEntry)) | None => String::new(),
            Some(Err(e)) => format!("; the old keychain copy stays (could not remove it: {e})"),
        };
        Ok(format!("file ({}){note}", if moved { "key moved" } else { "no keychain key to move" }))
    } else {
        let moved = match std::fs::read(&file) {
            Ok(k) => {
                let k = Zeroizing::new(k);
                if k.len() != 32 {
                    return Err("The key file is damaged (nothing changed).".into());
                }
                let e = entry(data).ok_or("This computer has no keychain (nothing changed).")?;
                e.set_secret(&k)
                    .map_err(|e| format!("Could not write the keychain (nothing changed): {e}"))?;
                if e.get_secret().ok().map(Zeroizing::new).as_deref().map(|v| &v[..]) != Some(&k[..]) {
                    return Err("The keychain copy did not read back (nothing changed).".into());
                }
                true
            }
            Err(_) => false,
        };
        std::fs::remove_file(&marker).map_err(|e| e.to_string())?;
        if moved {
            std::fs::remove_file(&file)
                .map_err(|e| format!("Moved, but could not remove the key file: {e}"))?;
        }
        Ok(format!("keychain ({})", if moved { "key moved" } else { "no key file to move" }))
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

    #[cfg(feature = "inspect")]
    #[test]
    fn the_inspect_file_setting_keeps_new_keys_in_the_file() {
        let dir = tempfile::tempdir().expect("dir");
        // No account yet: only the setting flips, and no keychain is needed.
        write_private(&dir.path().join(IN_FILE_MARKER), b"file\n").expect("marker");
        assert_eq!(key_store(dir.path())["store"], "file");
        assert_eq!(set_key_store(dir.path(), true).expect("same"), "already file");
        let (k, home) = create(dir.path()).expect("create");
        assert_eq!(home, KeyHome::File);
        let (got, home) = load(dir.path()).expect("load");
        assert_eq!((*got, home), (*k, KeyHome::File));
    }

    #[test]
    fn a_damaged_key_file_is_refused() {
        let dir = tempfile::tempdir().expect("dir");
        std::fs::write(dir.path().join(KEY_FILE), [1u8; 5]).expect("write");
        assert!(load(dir.path()).is_err());
    }
}
