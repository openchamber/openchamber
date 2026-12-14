//! What TSX imports as `SecureStore` from `openchamber-native`
//! (`src/host/secure-storage.ts` is its one caller). Each call runs on the
//! runtime's blocking threads, as a Keychain or Credential Manager call may
//! wait on the system, and resolves or rejects a promise.
//!
//! Rejections carry a `code` the shim branches on; a missing item is an
//! answer (`null`, `false`), never a rejection.

use nsh_core::prelude::*;

use super::{Access, SecretError};

/// The store is locked and may not ask the user now.
pub const LOCKED: &str = "ERR_SECRET_STORE_LOCKED";
/// The user or the system refused the app access.
pub const DENIED: &str = "ERR_SECRET_STORE_DENIED";
/// This platform or build has no store (NSH's own code for a missing feature).
pub const UNAVAILABLE: &str = "ERR_FEATURE_UNAVAILABLE_ON_PLATFORM";
/// The key, value or access class cannot be kept.
pub const INVALID: &str = "ERR_SECRET_STORE_INVALID";
/// An item is there but is not text this store wrote.
pub const CORRUPT: &str = "ERR_SECRET_STORE_CORRUPT";
/// The platform failed otherwise; `status` is its code.
pub const FAILED: &str = "ERR_SECRET_STORE_FAILED";

/// `error` as JS sees it: an `Error` (a `TypeError` for a refused argument)
/// with `code`, and `status` for a platform failure. No key or value in it.
pub(crate) fn js_error(error: SecretError) -> JsError {
    let message = error.message();
    match error {
        SecretError::Locked => JsError::Error(message).with_code(LOCKED),
        SecretError::Denied => JsError::Error(message).with_code(DENIED),
        SecretError::Unavailable(_) => JsError::Error(message).with_code(UNAVAILABLE),
        SecretError::Invalid(_) => JsError::Type(message).with_code(INVALID),
        SecretError::Corrupt => JsError::Error(message).with_code(CORRUPT),
        SecretError::Failed(status) => JsError::Error(message).with_code(FAILED).with("status", status),
    }
}

#[cfg(not(target_arch = "wasm32"))]
async fn run<R: Send + 'static>(work: impl FnOnce() -> Result<R, SecretError> + Send + 'static) -> Result<R, JsError> {
    match crate::sync::off_thread(work).await {
        Ok(result) => result.map_err(js_error),
        Err(_) => Err(JsError::Error("The secret store's call did not finish".to_owned()).with_code(FAILED)),
    }
}

#[cfg(target_arch = "wasm32")]
async fn run<R>(work: impl FnOnce() -> Result<R, SecretError>) -> Result<R, JsError> {
    // The browser implementation only validates input and reports unavailable.
    work().map_err(js_error)
}

/// The app's secret store: the OS keychain under the app's own service.
#[module]
pub struct SecureStore;

#[module]
impl SecureStore {
    /// The value kept as `key`, or `null` when there is none.
    pub async fn get(key: String) -> Result<Option<String>, JsError> {
        run(move || super::get(&key)).await
    }

    /// Keeps `value` as `key`'s, replacing one there. `access` is the
    /// package's `KeychainAccess` (0 to 4); every class is this device only.
    pub async fn set(key: String, value: String, access: u32) -> Result<(), JsError> {
        let access = Access::from_keychain_access(access).map_err(js_error)?;
        run(move || super::set(&key, &value, access)).await
    }

    /// Removes `key`: `true` when it was there, `false` when it was not.
    pub async fn remove(key: String) -> Result<bool, JsError> {
        run(move || super::remove(&key)).await
    }

    /// Which store the app keeps secrets in: `keychain-data-protection`
    /// (this device only), `keychain-login` (macOS without a keychain
    /// entitlement: not bound to the device), `credential-manager` or
    /// `secret-service`. Rejects as unavailable where there is none.
    pub async fn backend() -> Result<String, JsError> {
        run(|| super::backend().map(|backend| backend.name().to_owned())).await
    }

    /// Every key the app keeps, sorted.
    pub async fn keys() -> Result<Vec<String>, JsError> {
        run(super::keys).await
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn each_failure_has_a_code_of_its_own() {
        let cases = [
            (SecretError::Locked, LOCKED),
            (SecretError::Denied, DENIED),
            (SecretError::Unavailable("why"), UNAVAILABLE),
            (SecretError::Invalid("why"), INVALID),
            (SecretError::Corrupt, CORRUPT),
            (SecretError::Failed(-25299), FAILED),
        ];
        for (error, code) in cases {
            assert_eq!(js_error(error).code(), Some(code));
        }
    }

    #[test]
    fn a_platform_failure_carries_its_status_and_a_refused_argument_is_a_type_error() {
        let JsError::Fields(fields) = js_error(SecretError::Failed(-25299)) else { panic!("no fields") };
        assert_eq!(fields.field("status"), Some(&serde_json::json!(-25299)));
        let JsError::Fields(fields) = js_error(SecretError::Invalid("an empty key")) else { panic!("no fields") };
        assert_eq!(fields.class, nsh_core::element::ErrorClass::Type);
    }
}
