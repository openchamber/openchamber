//! Windows Credential Manager: one generic credential per key, its target
//! name the app's prefix and the key in hex ([`super::target_name`]), kept
//! for this user on this machine (`CRED_PERSIST_LOCAL_MACHINE`: it does not
//! roam with a roaming profile).
//!
//! Credential Manager encrypts the blob with the user's DPAPI key. It has no
//! per-app access control: any process running as the same user can read
//! the app's credentials, as with every other app's there. It has no lock
//! classes either, so `Access` changes nothing here.

use std::ffi::c_void;
use std::{ptr, slice};

use windows_sys::Win32::Foundation::GetLastError;
use windows_sys::Win32::Security::Credentials::{
    CRED_MAX_CREDENTIAL_BLOB_SIZE, CRED_PERSIST_LOCAL_MACHINE, CRED_TYPE_GENERIC, CREDENTIALW, CredDeleteW,
    CredEnumerateW, CredFree, CredReadW, CredWriteW,
};

use super::{Access, Backend, Classified, SecretError, SecretStore, target_name, windows_error};

/// `s` as a NUL-terminated UTF-16 string.
fn wide(s: &str) -> Vec<u16> {
    s.encode_utf16().chain(std::iter::once(0)).collect()
}

/// The text of NUL-terminated UTF-16 string `p`; `None` for a null or
/// ill-formed one.
///
/// # Safety
/// `p` is null or points to a NUL-terminated UTF-16 string.
unsafe fn from_wide(p: *const u16) -> Option<String> {
    if p.is_null() {
        return None;
    }
    let mut len = 0;
    // SAFETY: the string is NUL-terminated, per the caller.
    while unsafe { *p.add(len) } != 0 {
        len += 1;
    }
    // SAFETY: `len` units before the NUL are readable.
    String::from_utf16(unsafe { slice::from_raw_parts(p, len) }).ok()
}

/// What `CredReadW` and `CredEnumerateW` allocated, freed when dropped. The
/// callers zero the secret bytes in it first.
struct Allocated(*mut c_void);

impl Drop for Allocated {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: the pointer came from a Cred* call and is freed once.
            unsafe { CredFree(self.0) };
        }
    }
}

/// The meaning of the thread's last error.
fn last_error() -> Classified {
    // SAFETY: reads the calling thread's last-error value.
    windows_error(unsafe { GetLastError() })
}

fn failure(classified: Classified) -> SecretError {
    match classified {
        Classified::Error(error) => error,
        Classified::NotFound => SecretError::Failed(1168),
    }
}

/// The Credential Manager store.
pub(crate) struct CredentialManager;

impl SecretStore for CredentialManager {
    fn backend(&self) -> Result<Backend, SecretError> {
        Ok(Backend::CredentialManager)
    }
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>, SecretError> {
        let target = wide(&target_name::of(key));
        let mut credential: *mut CREDENTIALW = ptr::null_mut();
        // SAFETY: `target` is NUL-terminated; on success `credential` is ours to free.
        if unsafe { CredReadW(target.as_ptr(), CRED_TYPE_GENERIC, 0, &mut credential) } == 0 {
            return match last_error() {
                Classified::NotFound => Ok(None),
                Classified::Error(error) => Err(error),
            };
        }
        let _free = Allocated(credential.cast());
        // SAFETY: CredReadW succeeded, so `credential` points to a CREDENTIALW.
        let credential = unsafe { &*credential };
        let size = credential.CredentialBlobSize as usize;
        if size == 0 || credential.CredentialBlob.is_null() {
            return Ok(Some(Vec::new()));
        }
        // SAFETY: the blob is `size` bytes, owned by the allocation `_free` holds.
        let value = unsafe { slice::from_raw_parts(credential.CredentialBlob, size) }.to_vec();
        // SAFETY: as above; the allocation is writable and freed right after.
        unsafe { ptr::write_bytes(credential.CredentialBlob, 0, size) };
        Ok(Some(value))
    }

    fn set(&self, key: &str, value: &[u8], _access: Access) -> Result<(), SecretError> {
        if value.len() > CRED_MAX_CREDENTIAL_BLOB_SIZE as usize {
            return Err(SecretError::Invalid("a value longer than Credential Manager keeps (2560 bytes)"));
        }
        let mut target = wide(&target_name::of(key));
        let mut blob = value.to_vec();
        let credential = CREDENTIALW {
            Type: CRED_TYPE_GENERIC,
            TargetName: target.as_mut_ptr(),
            CredentialBlobSize: blob.len() as u32,
            CredentialBlob: if blob.is_empty() { ptr::null_mut() } else { blob.as_mut_ptr() },
            Persist: CRED_PERSIST_LOCAL_MACHINE,
            ..Default::default()
        };
        // SAFETY: every pointer in `credential` stays valid for the call.
        let written = unsafe { CredWriteW(&credential, 0) } != 0;
        blob.fill(0);
        if written { Ok(()) } else { Err(failure(last_error())) }
    }

    fn remove(&self, key: &str) -> Result<bool, SecretError> {
        let target = wide(&target_name::of(key));
        // SAFETY: `target` is NUL-terminated.
        if unsafe { CredDeleteW(target.as_ptr(), CRED_TYPE_GENERIC, 0) } != 0 {
            return Ok(true);
        }
        match last_error() {
            Classified::NotFound => Ok(false),
            Classified::Error(error) => Err(error),
        }
    }

    fn keys(&self) -> Result<Vec<String>, SecretError> {
        let filter = wide(&format!("{}*", target_name::prefix()));
        let mut count = 0u32;
        let mut credentials: *mut *mut CREDENTIALW = ptr::null_mut();
        // SAFETY: `filter` is NUL-terminated; on success `credentials` is ours to free.
        if unsafe { CredEnumerateW(filter.as_ptr(), 0, &mut count, &mut credentials) } == 0 {
            return match last_error() {
                Classified::NotFound => Ok(Vec::new()),
                Classified::Error(error) => Err(error),
            };
        }
        let _free = Allocated(credentials.cast());
        if credentials.is_null() {
            return Ok(Vec::new());
        }
        // SAFETY: CredEnumerateW returned `count` credential pointers.
        let all = unsafe { slice::from_raw_parts(credentials, count as usize) };
        let mut keys = Vec::with_capacity(all.len());
        for &credential in all {
            if credential.is_null() {
                continue;
            }
            // SAFETY: a credential of the enumeration, alive until `_free` drops.
            let credential = unsafe { &*credential };
            if !credential.CredentialBlob.is_null() {
                // SAFETY: the enumeration hands every blob back too; it is
                // writable, `CredentialBlobSize` bytes, and freed with `_free`.
                unsafe { ptr::write_bytes(credential.CredentialBlob, 0, credential.CredentialBlobSize as usize) };
            }
            if credential.Type != CRED_TYPE_GENERIC {
                continue;
            }
            // SAFETY: TargetName is null or NUL-terminated.
            if let Some(key) = unsafe { from_wide(credential.TargetName) }.as_deref().and_then(target_name::key_of) {
                keys.push(key);
            }
        }
        Ok(keys)
    }
}
