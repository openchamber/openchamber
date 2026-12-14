//! The app's secret store: connection tokens, request headers and the phone
//! account packages/ui keeps through `@aparajita/capacitor-secure-storage`
//! (`src/host/secure-storage.ts` maps that package onto [`get`], [`set`],
//! [`remove`] and [`keys`]).
//!
//! One interface ([`SecretStore`]) over the platform's own store, chosen at
//! build time:
//!
//! - macOS and iOS: the Keychain (`keychain.rs`), generic password items.
//! - Windows: Credential Manager (`credential_manager.rs`), generic
//!   credentials kept for this user on this machine.
//! - Linux: the Secret Service through the system's libsecret, loaded at
//!   run time (`secret_service.rs`); without libsecret every call fails
//!   with [`SecretError::Unavailable`].
//! - Android and the web: none in this build. Every call fails with
//!   [`SecretError::Unavailable`]. Android's Keystore needs the application
//!   `Context`, which NSH 0.9.0 keeps crate-private (DOCUMENTATION.md,
//!   *Secret store*).
//!
//! There is no fallback to a file, `nsh/storage` or `localStorage`: where the
//! platform store is missing or refuses, the call fails and says why.
//!
//! Every item lives under one service, the app's id plus [`NAMESPACE`], so the
//! app neither reads nor removes another program's items, and JS never names
//! the service. A missing item is an answer (`None`, `false`), never an
//! error. Values are never logged, and no error message carries a key or a
//! value.

use std::sync::{Mutex, MutexGuard};

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod keychain;

#[cfg(windows)]
mod credential_manager;

#[cfg(target_os = "linux")]
mod secret_service;

mod js;

pub use js::SecureStore;

/// The app's id, `nsh.json` `"id"`, read from the manifest the crate is built
/// with (a TSX app gets no `app_info()` in Rust). The test build carries its
/// own id (`dev.openchamber.nsh.testbuild`), so its secrets stay apart from
/// the app's. `None` when the manifest has no valid id: NSH then makes one up,
/// and the store refuses every call rather than guess, so such a build can
/// never reach the release app's secrets.
pub(crate) fn app_id() -> Option<&'static str> {
    static ID: std::sync::OnceLock<Option<String>> = std::sync::OnceLock::new();
    ID.get_or_init(|| manifest_app_id(include_str!("../../../../nsh.json"))).as_deref()
}

/// A manifest's id when it is a reverse-DNS name: at least two dot-separated
/// labels of ASCII letters, digits and hyphens.
fn manifest_app_id(manifest: &str) -> Option<String> {
    let manifest: serde_json::Value = serde_json::from_str(manifest).ok()?;
    let id = manifest.get("id")?.as_str()?;
    let labels: Vec<&str> = id.split('.').collect();
    let valid = labels.len() >= 2
        && labels.iter().all(|label| !label.is_empty() && label.bytes().all(|b| b.is_ascii_alphanumeric() || b == b'-'));
    valid.then(|| id.to_owned())
}

/// The store's namespace under the app's id.
pub(crate) const NAMESPACE: &str = "secure-storage";

/// The longest key, in UTF-8 bytes.
pub(crate) const MAX_KEY_BYTES: usize = 1024;

/// The longest value, in UTF-8 bytes. Windows keeps at most 2560 bytes
/// (`CRED_MAX_CREDENTIAL_BLOB_SIZE`) and refuses more there.
pub(crate) const MAX_VALUE_BYTES: usize = 64 * 1024;

/// The service every item of the app is kept under.
pub(crate) fn service() -> String {
    // Unreached without an id (the store is unavailable then); the stand-in is
    // still never the release service.
    format!("{}.{NAMESPACE}", app_id().unwrap_or("invalid-app-id"))
}

/// When the device lets the app read an item, as the package's
/// `KeychainAccess` asks. Every class is this device only: an item never
/// goes to a backup restored elsewhere or to iCloud Keychain.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Access {
    /// While the device is unlocked (`whenUnlocked`, `whenUnlockedThisDeviceOnly`).
    WhenUnlocked,
    /// After the first unlock since a restart (`afterFirstUnlock`, `afterFirstUnlockThisDeviceOnly`).
    AfterFirstUnlock,
    /// While unlocked, and only while the device has a passcode (`whenPasscodeSetThisDeviceOnly`).
    WhenPasscodeSet,
}

impl Access {
    /// The class of the package's `KeychainAccess` value `code`.
    pub fn from_keychain_access(code: u32) -> Result<Self, SecretError> {
        match code {
            0 | 1 => Ok(Access::WhenUnlocked),
            2 | 3 => Ok(Access::AfterFirstUnlock),
            4 => Ok(Access::WhenPasscodeSet),
            _ => Err(SecretError::Invalid("an unknown keychain access class")),
        }
    }
}

/// Why a call to the store failed. A missing item is not one of them.
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum SecretError {
    /// The store is locked (the device, the keychain or the collection) and
    /// may not ask the user now.
    Locked,
    /// The user or the system refused the app access.
    Denied,
    /// This platform, or this build of the app, has no store; the reason
    /// says which.
    Unavailable(&'static str),
    /// The call's key or value cannot be kept; the reason says why.
    Invalid(&'static str),
    /// An item is there but is not text this store wrote.
    Corrupt,
    /// The platform failed otherwise, with its own status code.
    Failed(i64),
}

impl SecretError {
    /// A message for people, with no key or value in it.
    pub fn message(&self) -> String {
        match self {
            SecretError::Locked => "The secret store is locked".to_owned(),
            SecretError::Denied => "Access to the secret store was denied".to_owned(),
            SecretError::Unavailable(reason) => format!("The secret store is not available: {reason}"),
            SecretError::Invalid(reason) => format!("The secret store refused the call: {reason}"),
            SecretError::Corrupt => "The secret store holds an item it cannot read as text".to_owned(),
            SecretError::Failed(status) => format!("The secret store failed (status {status})"),
        }
    }
}

/// What a platform status means here.
#[derive(Clone, Debug, PartialEq, Eq)]
pub(crate) enum Classified {
    /// No such item.
    NotFound,
    /// A failure.
    Error(SecretError),
}

/// The meaning of Keychain Services status `status` (`OSStatus`, not 0).
#[cfg_attr(not(any(target_os = "macos", target_os = "ios")), allow(dead_code))]
pub(crate) fn keychain_status(status: i32) -> Classified {
    match status {
        // errSecItemNotFound
        -25300 => Classified::NotFound,
        // errSecInteractionNotAllowed: locked, and no UI may be shown.
        -25308 => Classified::Error(SecretError::Locked),
        // errSecUserCanceled, errSecAuthFailed
        -128 | -25293 => Classified::Error(SecretError::Denied),
        // errSecMissingEntitlement
        -34018 => Classified::Error(SecretError::Unavailable("the app is not signed with a keychain entitlement")),
        // errSecNotAvailable
        -25291 => Classified::Error(SecretError::Unavailable("no keychain is available")),
        // errSecNoSuchKeychain
        -25294 => Classified::Error(SecretError::Unavailable("the default keychain is missing")),
        other => Classified::Error(SecretError::Failed(i64::from(other))),
    }
}

/// The meaning of Win32 error `code` after a `Cred*W` call failed.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) fn windows_error(code: u32) -> Classified {
    match code {
        // ERROR_NOT_FOUND
        1168 => Classified::NotFound,
        // ERROR_NO_SUCH_LOGON_SESSION: a service or a process without a user profile.
        1312 => Classified::Error(SecretError::Unavailable("this process has no logon session for Credential Manager")),
        // ERROR_ACCESS_DENIED
        5 => Classified::Error(SecretError::Denied),
        other => Classified::Error(SecretError::Failed(i64::from(other))),
    }
}

/// The GError domains the Secret Service's failures come in.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum GErrorDomain {
    /// libsecret's `SECRET_ERROR`.
    Secret,
    /// gio's `G_IO_ERROR`.
    Io,
    /// gio's `G_DBUS_ERROR`.
    Dbus,
    /// Any other.
    Other,
}

/// The meaning of a libsecret `GError` in `domain` with `code`. A missing
/// item comes back with no error at all, so no code here means not found.
#[cfg_attr(not(target_os = "linux"), allow(dead_code))]
pub(crate) fn secret_service_error(domain: GErrorDomain, code: i32) -> Classified {
    use GErrorDomain::*;
    let no_daemon = SecretError::Unavailable("no Secret Service is running on the session bus");
    match (domain, code) {
        // SECRET_ERROR_IS_LOCKED
        (Secret, 2) => Classified::Error(SecretError::Locked),
        // SECRET_ERROR_NO_SUCH_OBJECT: on a store, the default collection is missing.
        (Secret, 3) => Classified::Error(SecretError::Unavailable("the Secret Service has no default collection")),
        // G_IO_ERROR_CANCELLED: the user dismissed the unlock prompt.
        (Io, 19) => Classified::Error(SecretError::Denied),
        // G_IO_ERROR_NOT_FOUND, G_IO_ERROR_CONNECTION_REFUSED: no session bus to reach.
        (Io, 1 | 39) => Classified::Error(SecretError::Unavailable("no session bus is reachable")),
        // G_DBUS_ERROR_SERVICE_UNKNOWN, _NAME_HAS_NO_OWNER, _NO_SERVER, _DISCONNECTED, _SPAWN_*
        (Dbus, 2 | 3 | 11 | 15 | 23..=34) => Classified::Error(no_daemon),
        // G_DBUS_ERROR_ACCESS_DENIED, _AUTH_FAILED
        (Dbus, 9 | 10) => Classified::Error(SecretError::Denied),
        (_, code) => Classified::Error(SecretError::Failed(i64::from(code))),
    }
}

/// Which store the process keeps secrets in.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Backend {
    /// The Keychain's data protection keychain: this device only.
    KeychainDataProtection,
    /// The macOS login keychain: the login password and the app's ACL, not bound to the device.
    KeychainLogin,
    /// Windows Credential Manager.
    CredentialManager,
    /// The Secret Service through libsecret.
    SecretService,
}

impl Backend {
    /// Its name as JS sees it.
    pub fn name(self) -> &'static str {
        match self {
            Backend::KeychainDataProtection => "keychain-data-protection",
            Backend::KeychainLogin => "keychain-login",
            Backend::CredentialManager => "credential-manager",
            Backend::SecretService => "secret-service",
        }
    }
}

/// The platform's store.
pub(crate) trait SecretStore: Sync {
    /// Which store this is, settled now where the platform decides at run time.
    fn backend(&self) -> Result<Backend, SecretError>;
    /// The value of `key`, `None` when there is none.
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>, SecretError>;
    /// Keeps `value` as `key`'s, replacing one there.
    fn set(&self, key: &str, value: &[u8], access: Access) -> Result<(), SecretError>;
    /// Removes `key`; `false` when there was none.
    fn remove(&self, key: &str) -> Result<bool, SecretError>;
    /// Every key of the app's service, in no order.
    fn keys(&self) -> Result<Vec<String>, SecretError>;
}

/// The store of a platform this build has none for.
struct Unsupported(&'static str);

impl SecretStore for Unsupported {
    fn backend(&self) -> Result<Backend, SecretError> {
        Err(SecretError::Unavailable(self.0))
    }
    fn get(&self, _key: &str) -> Result<Option<Vec<u8>>, SecretError> {
        Err(SecretError::Unavailable(self.0))
    }
    fn set(&self, _key: &str, _value: &[u8], _access: Access) -> Result<(), SecretError> {
        Err(SecretError::Unavailable(self.0))
    }
    fn remove(&self, _key: &str) -> Result<bool, SecretError> {
        Err(SecretError::Unavailable(self.0))
    }
    fn keys(&self) -> Result<Vec<String>, SecretError> {
        Err(SecretError::Unavailable(self.0))
    }
}

fn backend_store() -> &'static dyn SecretStore {
    if app_id().is_none() {
        static NO_ID: Unsupported = Unsupported("the app's nsh.json has no valid id");
        return &NO_ID;
    }
    #[cfg(any(target_os = "macos", target_os = "ios"))]
    {
        static STORE: keychain::Keychain = keychain::Keychain;
        &STORE
    }
    #[cfg(windows)]
    {
        static STORE: credential_manager::CredentialManager = credential_manager::CredentialManager;
        &STORE
    }
    #[cfg(target_os = "android")]
    {
        static STORE: Unsupported = Unsupported("this build has no Android Keystore store");
        &STORE
    }
    #[cfg(target_arch = "wasm32")]
    {
        static STORE: Unsupported = Unsupported("a page has no OS secret store");
        &STORE
    }
    #[cfg(target_os = "linux")]
    {
        static STORE: secret_service::SecretService = secret_service::SecretService;
        &STORE
    }
    #[cfg(not(any(target_os = "macos", target_os = "ios", windows, target_os = "linux", target_os = "android", target_arch = "wasm32")))]
    {
        static STORE: Unsupported = Unsupported("this platform has no secret store in this build");
        &STORE
    }
}

/// One call at a time: a set is a read and a write, and `clear` a list and
/// removals.
fn exclusive() -> MutexGuard<'static, ()> {
    static LOCK: Mutex<()> = Mutex::new(());
    LOCK.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// A key the store takes: not empty, at most [`MAX_KEY_BYTES`], no NUL.
pub(crate) fn check_key(key: &str) -> Result<(), SecretError> {
    if key.is_empty() {
        return Err(SecretError::Invalid("an empty key"));
    }
    if key.len() > MAX_KEY_BYTES {
        return Err(SecretError::Invalid("a key longer than 1024 bytes"));
    }
    if key.contains('\0') {
        return Err(SecretError::Invalid("a key with a NUL character"));
    }
    Ok(())
}

/// A value the store takes: at most [`MAX_VALUE_BYTES`].
pub(crate) fn check_value(value: &str) -> Result<(), SecretError> {
    if value.len() > MAX_VALUE_BYTES {
        return Err(SecretError::Invalid("a value longer than 64 KiB"));
    }
    Ok(())
}

/// An item's bytes as the text this store wrote.
pub(crate) fn decode_value(bytes: Vec<u8>) -> Result<String, SecretError> {
    String::from_utf8(bytes).map_err(|_| SecretError::Corrupt)
}

/// The value of `key`, `None` when there is none.
pub fn get(key: &str) -> Result<Option<String>, SecretError> {
    check_key(key)?;
    let _one = exclusive();
    backend_store().get(key)?.map(decode_value).transpose()
}

/// Keeps `value` as `key`'s, readable as `access` says.
pub fn set(key: &str, value: &str, access: Access) -> Result<(), SecretError> {
    check_key(key)?;
    check_value(value)?;
    let _one = exclusive();
    backend_store().set(key, value.as_bytes(), access)
}

/// Removes `key`; `false` when there was none.
pub fn remove(key: &str) -> Result<bool, SecretError> {
    check_key(key)?;
    let _one = exclusive();
    backend_store().remove(key)
}

/// Which store the process keeps secrets in.
pub fn backend() -> Result<Backend, SecretError> {
    let _one = exclusive();
    backend_store().backend()
}

/// Every key the app keeps, sorted.
pub fn keys() -> Result<Vec<String>, SecretError> {
    let _one = exclusive();
    let mut keys = backend_store().keys()?;
    keys.sort();
    keys.dedup();
    Ok(keys)
}

/// Windows target names compare without case, so a key goes into one as the
/// lowercase hex of its UTF-8 bytes: `Token` and `token` stay two items, and
/// no key can reach outside the app's prefix.
#[cfg_attr(not(windows), allow(dead_code))]
pub(crate) mod target_name {
    /// What every target name of the app starts with.
    pub(crate) fn prefix() -> String {
        format!("{}/", super::service())
    }

    /// The target name of `key`.
    pub(crate) fn of(key: &str) -> String {
        let mut name = prefix();
        for byte in key.bytes() {
            name.push(char::from(b"0123456789abcdef"[usize::from(byte >> 4)]));
            name.push(char::from(b"0123456789abcdef"[usize::from(byte & 0x0f)]));
        }
        name
    }

    /// The key of target name `name`; `None` for a name this store did not
    /// write (another prefix, uppercase or odd hex, bytes that are not UTF-8).
    pub(crate) fn key_of(name: &str) -> Option<String> {
        let hex = name.strip_prefix(&prefix())?;
        if hex.is_empty() || hex.len() % 2 != 0 {
            return None;
        }
        let digit = |c: u8| match c {
            b'0'..=b'9' => Some(c - b'0'),
            b'a'..=b'f' => Some(c - b'a' + 10),
            _ => None,
        };
        let bytes = hex
            .as_bytes()
            .chunks(2)
            .map(|pair| Some(digit(pair[0])? << 4 | digit(pair[1])?))
            .collect::<Option<Vec<u8>>>()?;
        String::from_utf8(bytes).ok()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_service_is_the_app_id_from_nsh_json_and_the_namespace() {
        let manifest: serde_json::Value = serde_json::from_str(include_str!("../../../../nsh.json")).unwrap();
        let id = manifest["id"].as_str().unwrap();
        assert_eq!(app_id(), Some(id));
        assert_eq!(service(), format!("{id}.secure-storage"));
        // Only the release id gives the release service: the test build's secrets never share it.
        if id != "dev.openchamber.nsh" {
            assert_ne!(service(), "dev.openchamber.nsh.secure-storage");
        }
    }

    #[test]
    fn a_manifest_without_a_valid_id_gives_no_app_id() {
        assert_eq!(manifest_app_id(r#"{"id":"dev.openchamber.nsh.testbuild"}"#).as_deref(), Some("dev.openchamber.nsh.testbuild"));
        for manifest in [r#"{}"#, r#"{"id":null}"#, r#"{"id":7}"#, r#"{"id":""}"#, r#"{"id":"nsh"}"#, r#"{"id":"dev..nsh"}"#, r#"{"id":"dev.nsh/x"}"#, "not json"] {
            assert_eq!(manifest_app_id(manifest), None, "{manifest}");
        }
    }

    #[test]
    fn keys_must_be_non_empty_short_and_free_of_nul() {
        assert_eq!(check_key("openchamber.mobile.token.https%3A%2F%2Fa"), Ok(()));
        assert!(matches!(check_key(""), Err(SecretError::Invalid(_))));
        assert!(matches!(check_key("a\0b"), Err(SecretError::Invalid(_))));
        assert_eq!(check_key(&"k".repeat(MAX_KEY_BYTES)), Ok(()));
        assert!(matches!(check_key(&"k".repeat(MAX_KEY_BYTES + 1)), Err(SecretError::Invalid(_))));
        assert_eq!(check_value(&"v".repeat(MAX_VALUE_BYTES)), Ok(()));
        assert!(matches!(check_value(&"v".repeat(MAX_VALUE_BYTES + 1)), Err(SecretError::Invalid(_))));
    }

    #[test]
    fn a_stored_value_that_is_not_utf8_is_corrupt_not_missing() {
        assert_eq!(decode_value(b"secret".to_vec()), Ok("secret".to_owned()));
        assert_eq!(decode_value(vec![0xff, 0xfe]), Err(SecretError::Corrupt));
    }

    #[test]
    fn every_access_class_is_this_device_only_and_unknown_ones_are_refused() {
        assert_eq!(Access::from_keychain_access(0), Ok(Access::WhenUnlocked));
        assert_eq!(Access::from_keychain_access(1), Ok(Access::WhenUnlocked));
        assert_eq!(Access::from_keychain_access(2), Ok(Access::AfterFirstUnlock));
        assert_eq!(Access::from_keychain_access(3), Ok(Access::AfterFirstUnlock));
        assert_eq!(Access::from_keychain_access(4), Ok(Access::WhenPasscodeSet));
        assert!(matches!(Access::from_keychain_access(5), Err(SecretError::Invalid(_))));
    }

    #[test]
    fn keychain_statuses_keep_missing_locked_denied_and_unavailable_apart() {
        assert_eq!(keychain_status(-25300), Classified::NotFound);
        assert_eq!(keychain_status(-25308), Classified::Error(SecretError::Locked));
        assert_eq!(keychain_status(-128), Classified::Error(SecretError::Denied));
        assert_eq!(keychain_status(-25293), Classified::Error(SecretError::Denied));
        assert!(matches!(keychain_status(-34018), Classified::Error(SecretError::Unavailable(_))));
        assert!(matches!(keychain_status(-25291), Classified::Error(SecretError::Unavailable(_))));
        assert_eq!(keychain_status(-50), Classified::Error(SecretError::Failed(-50)));
    }

    #[test]
    fn windows_errors_keep_missing_denied_and_unavailable_apart() {
        assert_eq!(windows_error(1168), Classified::NotFound);
        assert_eq!(windows_error(5), Classified::Error(SecretError::Denied));
        assert!(matches!(windows_error(1312), Classified::Error(SecretError::Unavailable(_))));
        assert_eq!(windows_error(87), Classified::Error(SecretError::Failed(87)));
    }

    #[test]
    fn secret_service_errors_keep_locked_denied_and_unavailable_apart() {
        use GErrorDomain::*;
        assert_eq!(secret_service_error(Secret, 2), Classified::Error(SecretError::Locked));
        assert!(matches!(secret_service_error(Secret, 3), Classified::Error(SecretError::Unavailable(_))));
        assert_eq!(secret_service_error(Io, 19), Classified::Error(SecretError::Denied));
        assert!(matches!(secret_service_error(Io, 39), Classified::Error(SecretError::Unavailable(_))));
        for code in [2, 3, 11, 15, 23, 34] {
            assert!(matches!(secret_service_error(Dbus, code), Classified::Error(SecretError::Unavailable(_))));
        }
        assert_eq!(secret_service_error(Dbus, 9), Classified::Error(SecretError::Denied));
        assert_eq!(secret_service_error(Secret, 1), Classified::Error(SecretError::Failed(1)));
        assert_eq!(secret_service_error(Other, 2), Classified::Error(SecretError::Failed(2)));
    }

    #[test]
    fn backend_names_tell_the_two_keychains_apart() {
        assert_eq!(Backend::KeychainDataProtection.name(), "keychain-data-protection");
        assert_eq!(Backend::KeychainLogin.name(), "keychain-login");
        assert_eq!(Backend::CredentialManager.name(), "credential-manager");
        assert_eq!(Backend::SecretService.name(), "secret-service");
    }

    #[test]
    fn messages_name_neither_key_nor_value() {
        for error in [
            SecretError::Locked,
            SecretError::Denied,
            SecretError::Unavailable("why"),
            SecretError::Invalid("why"),
            SecretError::Corrupt,
            SecretError::Failed(-1),
        ] {
            assert!(error.message().starts_with("The secret store") || error.message().starts_with("Access to the secret store"));
        }
    }

    #[test]
    fn windows_target_names_keep_case_and_stay_under_the_prefix() {
        let upper = target_name::of("Token");
        let lower = target_name::of("token");
        assert_ne!(upper.to_lowercase(), lower.to_lowercase());
        assert_eq!(upper, format!("{}/546f6b656e", service()));
        assert_eq!(target_name::key_of(&upper).as_deref(), Some("Token"));
        let unicode = "ключ/*?";
        assert_eq!(target_name::key_of(&target_name::of(unicode)).as_deref(), Some(unicode));
        assert!(target_name::of("../other*").strip_prefix(&target_name::prefix()).unwrap().bytes().all(|b| b.is_ascii_hexdigit()));
    }

    #[test]
    fn windows_target_names_this_store_did_not_write_are_skipped() {
        assert_eq!(target_name::key_of("other.app/546f6b656e"), None);
        assert_eq!(target_name::key_of(&format!("{}/", service())), None);
        assert_eq!(target_name::key_of(&format!("{}/546", service())), None);
        assert_eq!(target_name::key_of(&format!("{}/546F", service())), None);
        assert_eq!(target_name::key_of(&format!("{}/zz", service())), None);
        assert_eq!(target_name::key_of(&format!("{}/fffe", service())), None);
    }
}
