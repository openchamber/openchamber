//! The Keychain on macOS and iOS: one generic password item per key, with
//! `kSecAttrService` the app's service and `kSecAttrAccount` the key.
//!
//! Every item is this device only and never synchronized
//! (`kSecAttrSynchronizable` false, `kSecAttrAccessible*ThisDeviceOnly`), so
//! a token stays out of iCloud Keychain and out of backups restored on
//! another device.
//!
//! iOS always uses its data protection keychain. On macOS the data protection
//! keychain (`kSecUseDataProtectionKeychain`) needs the app signed with a
//! keychain access group; a build without one (`errSecMissingEntitlement`:
//! an unsigned or Developer ID build without a provisioning profile) uses the
//! login keychain for the rest of the process. The two guarantee different
//! things:
//!
//! - Data protection keychain: the requested `ThisDeviceOnly` class, never
//!   synchronized; the item cannot leave the device.
//! - Login keychain: encrypted under the user's login keychain password, the
//!   item's ACL trusting only the app that created it (by code signature),
//!   not synchronized to iCloud. `kSecAttrAccessible` does not apply, so the
//!   item is not bound to the device: it moves with the keychain file
//!   (Migration Assistant, a copied `login.keychain-db`).
//!
//! The switch is logged once (no key or value) and [`backend`] reports which
//! one the process uses (`SecureStore.backend()` in JS).

use std::ptr;
#[cfg(target_os = "macos")]
use std::sync::atomic::{AtomicU8, Ordering};

use core_foundation::array::CFArray;
use core_foundation::base::{CFType, CFTypeRef, TCFType};
use core_foundation::boolean::CFBoolean;
use core_foundation::data::CFData;
use core_foundation::dictionary::CFDictionary;
use core_foundation::string::{CFString, CFStringRef};
use security_framework_sys::access_control::{
    kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly, kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly,
    kSecAttrAccessibleWhenUnlockedThisDeviceOnly,
};
use security_framework_sys::item::{
    kSecAttrAccount, kSecAttrLabel, kSecAttrService, kSecAttrSynchronizable, kSecClass, kSecClassGenericPassword,
    kSecMatchLimit, kSecMatchLimitAll, kSecReturnAttributes, kSecReturnData, kSecUseDataProtectionKeychain,
    kSecValueData,
};
use security_framework_sys::keychain_item::{SecItemAdd, SecItemCopyMatching, SecItemDelete, SecItemUpdate};

use super::{Access, Backend, Classified, SecretError, SecretStore, keychain_status, service};

// security-framework-sys 2.17 declares the accessibility classes but not the
// attribute that takes them.
#[link(name = "Security", kind = "framework")]
unsafe extern "C" {
    static kSecAttrAccessible: CFStringRef;
}

const ERR_SEC_SUCCESS: i32 = 0;
const ERR_SEC_ITEM_NOT_FOUND: i32 = -25300;
const ERR_SEC_DUPLICATE_ITEM: i32 = -25299;
#[cfg(target_os = "macos")]
const ERR_SEC_MISSING_ENTITLEMENT: i32 = -34018;

/// Which keychain a call goes to.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
enum Mode {
    /// The data protection keychain: iOS, and macOS when the app is entitled.
    DataProtection,
    /// The macOS login keychain, for a build with no keychain entitlement.
    #[cfg(target_os = "macos")]
    Login,
}

/// The macOS mode the process settled on: 0 not yet known, 1 the data
/// protection keychain, 2 the login keychain.
#[cfg(target_os = "macos")]
static MAC_MODE: AtomicU8 = AtomicU8::new(0);

/// Runs `op` against the keychain the process uses, settling it on the first
/// call that reaches the Keychain.
fn in_keychain<R>(op: impl Fn(Mode) -> Result<R, i32>) -> Result<R, i32> {
    #[cfg(target_os = "ios")]
    {
        op(Mode::DataProtection)
    }
    #[cfg(target_os = "macos")]
    {
        if MAC_MODE.load(Ordering::Acquire) == 2 {
            return op(Mode::Login);
        }
        match op(Mode::DataProtection) {
            Err(ERR_SEC_MISSING_ENTITLEMENT) => {
                if MAC_MODE.swap(2, Ordering::AcqRel) != 2 {
                    eprintln!(
                        "[secure-store] no keychain entitlement: secrets go to the login keychain, protected by the login password and this app's signature but not bound to this device"
                    );
                }
                op(Mode::Login)
            }
            result => {
                let _ = MAC_MODE.compare_exchange(0, 1, Ordering::AcqRel, Ordering::Acquire);
                result
            }
        }
    }
}

fn attr(name: CFStringRef) -> CFString {
    // SAFETY: `name` is one of Security.framework's constant strings, which live for the process.
    unsafe { CFString::wrap_under_get_rule(name) }
}

/// The query naming the app's items, `account`'s only when given.
fn query(service: &CFString, account: Option<&str>, mode: Mode) -> Vec<(CFString, CFType)> {
    let mut pairs = vec![
        (attr(unsafe { kSecClass }), attr(unsafe { kSecClassGenericPassword }).into_CFType()),
        (attr(unsafe { kSecAttrService }), service.as_CFType()),
    ];
    if let Some(account) = account {
        pairs.push((attr(unsafe { kSecAttrAccount }), CFString::new(account).into_CFType()));
    }
    // The login keychain never synchronizes; the attribute is the data
    // protection keychain's.
    if mode == Mode::DataProtection {
        pairs.push((attr(unsafe { kSecAttrSynchronizable }), CFBoolean::false_value().into_CFType()));
        pairs.push((attr(unsafe { kSecUseDataProtectionKeychain }), CFBoolean::true_value().into_CFType()));
    }
    pairs
}

fn accessible(access: Access) -> CFType {
    let class = match access {
        Access::WhenUnlocked => unsafe { kSecAttrAccessibleWhenUnlockedThisDeviceOnly },
        Access::AfterFirstUnlock => unsafe { kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly },
        Access::WhenPasscodeSet => unsafe { kSecAttrAccessibleWhenPasscodeSetThisDeviceOnly },
    };
    attr(class).into_CFType()
}

fn dictionary(pairs: &[(CFString, CFType)]) -> CFDictionary<CFString, CFType> {
    CFDictionary::from_CFType_pairs(pairs)
}

/// `SecItemCopyMatching`'s result, owned; `None` when nothing matched.
fn copy_matching(pairs: &[(CFString, CFType)]) -> Result<Option<CFType>, i32> {
    let query = dictionary(pairs);
    let mut result: CFTypeRef = ptr::null();
    // SAFETY: `query` is a valid dictionary; on success `result` is a +1 reference we take over.
    let status = unsafe { SecItemCopyMatching(query.as_concrete_TypeRef(), &mut result) };
    match status {
        ERR_SEC_SUCCESS if !result.is_null() => Ok(Some(unsafe { CFType::wrap_under_create_rule(result) })),
        ERR_SEC_SUCCESS | ERR_SEC_ITEM_NOT_FOUND => Ok(None),
        other => Err(other),
    }
}

fn failure(status: i32) -> SecretError {
    match keychain_status(status) {
        Classified::Error(error) => error,
        // A not-found the operation did not expect as an answer.
        Classified::NotFound => SecretError::Failed(i64::from(status)),
    }
}

/// The Keychain store.
pub(crate) struct Keychain;

impl SecretStore for Keychain {
    fn backend(&self) -> Result<Backend, SecretError> {
        // A lookup that changes nothing settles the macOS mode; its own
        // result (an item, none, a locked keychain) does not matter here.
        let service = CFString::new(&service());
        let _ = in_keychain(|mode| {
            let mut pairs = query(&service, None, mode);
            pairs.push((attr(unsafe { kSecReturnAttributes }), CFBoolean::true_value().into_CFType()));
            copy_matching(&pairs).map(|_| ())
        });
        #[cfg(target_os = "macos")]
        if MAC_MODE.load(Ordering::Acquire) == 2 {
            return Ok(Backend::KeychainLogin);
        }
        Ok(Backend::KeychainDataProtection)
    }

    fn get(&self, key: &str) -> Result<Option<Vec<u8>>, SecretError> {
        let service = CFString::new(&service());
        let found = in_keychain(|mode| {
            let mut pairs = query(&service, Some(key), mode);
            pairs.push((attr(unsafe { kSecReturnData }), CFBoolean::true_value().into_CFType()));
            copy_matching(&pairs)
        })
        .map_err(failure)?;
        match found {
            None => Ok(None),
            Some(value) => value.downcast_into::<CFData>().map(|data| Some(data.bytes().to_vec())).ok_or(SecretError::Corrupt),
        }
    }

    fn set(&self, key: &str, value: &[u8], access: Access) -> Result<(), SecretError> {
        let service = CFString::new(&service());
        let data = CFData::from_buffer(value);
        in_keychain(|mode| {
            let mut changes = vec![(attr(unsafe { kSecValueData }), data.as_CFType())];
            if mode == Mode::DataProtection {
                changes.push((attr(unsafe { kSecAttrAccessible }), accessible(access)));
            }
            let update = || {
                let target = dictionary(&query(&service, Some(key), mode));
                // SAFETY: both are valid dictionaries for the duration of the call.
                unsafe { SecItemUpdate(target.as_concrete_TypeRef(), dictionary(&changes).as_concrete_TypeRef()) }
            };
            match update() {
                ERR_SEC_SUCCESS => return Ok(()),
                ERR_SEC_ITEM_NOT_FOUND => {}
                other => return Err(other),
            }
            // No kSecAttrAccess and no kSecAttrAccessControl: in the login
            // keychain a new item gets the default ACL, which trusts only the
            // app that created it (its code signature). Never widen it.
            let mut item = query(&service, Some(key), mode);
            item.extend(changes.iter().cloned());
            item.push((attr(unsafe { kSecAttrLabel }), CFString::new("OpenChamber").into_CFType()));
            // SAFETY: `item` is a valid dictionary; no result is asked for.
            match unsafe { SecItemAdd(dictionary(&item).as_concrete_TypeRef(), ptr::null_mut()) } {
                ERR_SEC_SUCCESS => Ok(()),
                // Added between the update and the add, by another process of the app.
                ERR_SEC_DUPLICATE_ITEM => match update() {
                    ERR_SEC_SUCCESS => Ok(()),
                    other => Err(other),
                },
                other => Err(other),
            }
        })
        .map_err(failure)
    }

    fn remove(&self, key: &str) -> Result<bool, SecretError> {
        let service = CFString::new(&service());
        in_keychain(|mode| {
            let target = dictionary(&query(&service, Some(key), mode));
            // SAFETY: `target` is a valid dictionary.
            match unsafe { SecItemDelete(target.as_concrete_TypeRef()) } {
                ERR_SEC_SUCCESS => Ok(true),
                ERR_SEC_ITEM_NOT_FOUND => Ok(false),
                other => Err(other),
            }
        })
        .map_err(failure)
    }

    fn keys(&self) -> Result<Vec<String>, SecretError> {
        let service = CFString::new(&service());
        let found = in_keychain(|mode| {
            let mut pairs = query(&service, None, mode);
            pairs.push((attr(unsafe { kSecReturnAttributes }), CFBoolean::true_value().into_CFType()));
            pairs.push((attr(unsafe { kSecMatchLimit }), attr(unsafe { kSecMatchLimitAll }).into_CFType()));
            copy_matching(&pairs)
        })
        .map_err(failure)?;
        let Some(found) = found else { return Ok(Vec::new()) };
        let items = found.downcast_into::<CFArray>().ok_or(SecretError::Corrupt)?;
        let account = unsafe { kSecAttrAccount } as *const std::ffi::c_void;
        let mut keys = Vec::with_capacity(items.len() as usize);
        for raw in items.iter() {
            // SAFETY: an element of a live array, retained by the wrapper for as long as we use it.
            let item = unsafe { CFType::wrap_under_get_rule(*raw as CFTypeRef) };
            let Some(attributes) = item.downcast_into::<CFDictionary>() else { continue };
            let Some(name) = attributes.find(account) else { continue };
            // SAFETY: a value of a live dictionary, retained by the wrapper.
            let name = unsafe { CFType::wrap_under_get_rule(*name as CFTypeRef) };
            if let Some(name) = name.downcast_into::<CFString>() {
                keys.push(name.to_string());
            }
        }
        Ok(keys)
    }
}
