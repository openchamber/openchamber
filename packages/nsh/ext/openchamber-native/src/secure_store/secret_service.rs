//! The Secret Service on Linux (GNOME Keyring, KWallet, KeePassXC), through
//! the system's libsecret loaded at run time: `libsecret-1.so.0`, else
//! `libsecret-1.so`. Nothing links against it, so a machine without it runs
//! the app and the store answers unavailable.
//!
//! One password item per key, schema `dev.openchamber.nsh.SecureStorage`
//! with string attributes `service` (the app's service) and `key`, kept in
//! the default collection (the login keyring) with a label naming the app.
//! libsecret talks to the daemon over the user's session bus and negotiates
//! the encrypted transfer session itself.
//!
//! The Secret Service is per user: any process of the same user can read an
//! unlocked item, as with Windows' Credential Manager. Unlocking a locked
//! collection may show the daemon's prompt; the call waits for it.
//!
//! glib and gobject functions (`g_hash_table_*`, `g_list_free_full`,
//! `g_object_unref`, the error quarks) are looked up through libsecret's
//! handle, which reaches the libraries it depends on.

use std::ffi::{CStr, c_char, c_int, c_uint, c_void};
use std::ptr;
use std::sync::OnceLock;

use super::{Access, Backend, Classified, GErrorDomain, SecretError, SecretStore, secret_service_error, service};

const SCHEMA_NAME: &CStr = c"dev.openchamber.nsh.SecureStorage";
const ATTR_SERVICE: &CStr = c"service";
const ATTR_KEY: &CStr = c"key";
/// `SECRET_COLLECTION_DEFAULT`.
const COLLECTION_DEFAULT: &CStr = c"default";
const LABEL: &CStr = c"OpenChamber secret";

/// `SECRET_SCHEMA_ATTRIBUTE_STRING`.
const ATTRIBUTE_STRING: c_int = 0;
/// `SECRET_SCHEMA_NONE`: items match on the schema name too.
const SCHEMA_NONE: c_int = 0;
/// `SECRET_SEARCH_ALL`: every match, not the first.
const SEARCH_ALL: c_int = 1 << 1;

#[repr(C)]
struct SchemaAttribute {
    name: *const c_char,
    kind: c_int,
}

/// libsecret's `SecretSchema`, its private fields included.
#[repr(C)]
struct Schema {
    name: *const c_char,
    flags: c_int,
    attributes: [SchemaAttribute; 32],
    reserved: c_int,
    reserved1: *mut c_void,
    reserved2: *mut c_void,
    reserved3: *mut c_void,
    reserved4: *mut c_void,
    reserved5: *mut c_void,
    reserved6: *mut c_void,
    reserved7: *mut c_void,
}

fn schema() -> Schema {
    let mut attributes: [SchemaAttribute; 32] = std::array::from_fn(|_| SchemaAttribute { name: ptr::null(), kind: 0 });
    attributes[0] = SchemaAttribute { name: ATTR_SERVICE.as_ptr(), kind: ATTRIBUTE_STRING };
    attributes[1] = SchemaAttribute { name: ATTR_KEY.as_ptr(), kind: ATTRIBUTE_STRING };
    Schema {
        name: SCHEMA_NAME.as_ptr(),
        flags: SCHEMA_NONE,
        attributes,
        reserved: 0,
        reserved1: ptr::null_mut(),
        reserved2: ptr::null_mut(),
        reserved3: ptr::null_mut(),
        reserved4: ptr::null_mut(),
        reserved5: ptr::null_mut(),
        reserved6: ptr::null_mut(),
        reserved7: ptr::null_mut(),
    }
}

/// glib's `GError`.
#[repr(C)]
struct GError {
    domain: u32,
    code: c_int,
    message: *mut c_char,
}

/// glib's `GList`.
#[repr(C)]
struct GList {
    data: *mut c_void,
    next: *mut GList,
    prev: *mut GList,
}

type GHashTable = c_void;
type HashFn = unsafe extern "C" fn(*const c_void) -> c_uint;
type EqualFn = unsafe extern "C" fn(*const c_void, *const c_void) -> c_int;
type DestroyFn = unsafe extern "C" fn(*mut c_void);
type QuarkFn = unsafe extern "C" fn() -> u32;

/// The functions the store calls, looked up once.
struct Api {
    store: unsafe extern "C" fn(*const Schema, *mut GHashTable, *const c_char, *const c_char, *const c_char, *mut c_void, *mut *mut GError) -> c_int,
    lookup: unsafe extern "C" fn(*const Schema, *mut GHashTable, *mut c_void, *mut *mut GError) -> *mut c_char,
    clear: unsafe extern "C" fn(*const Schema, *mut GHashTable, *mut c_void, *mut *mut GError) -> c_int,
    /// libsecret 0.19 and later.
    search: Option<unsafe extern "C" fn(*const Schema, *mut GHashTable, c_int, *mut c_void, *mut *mut GError) -> *mut GList>,
    retrievable_attributes: Option<unsafe extern "C" fn(*mut c_void) -> *mut GHashTable>,
    password_free: unsafe extern "C" fn(*mut c_char),
    hash_table_new: unsafe extern "C" fn(HashFn, EqualFn) -> *mut GHashTable,
    hash_table_insert: unsafe extern "C" fn(*mut GHashTable, *mut c_void, *mut c_void) -> c_int,
    hash_table_lookup: unsafe extern "C" fn(*mut GHashTable, *const c_void) -> *mut c_void,
    hash_table_unref: unsafe extern "C" fn(*mut GHashTable),
    str_hash: HashFn,
    str_equal: EqualFn,
    list_free_full: unsafe extern "C" fn(*mut GList, DestroyFn),
    object_unref: DestroyFn,
    error_free: unsafe extern "C" fn(*mut GError),
    secret_error_quark: QuarkFn,
    io_error_quark: QuarkFn,
    dbus_error_quark: QuarkFn,
}

/// `name` from `handle` as a function of type `T`; `None` when absent.
///
/// # Safety
/// `T` is a function pointer type matching the symbol's C signature.
unsafe fn symbol<T: Copy>(handle: *mut c_void, name: &CStr) -> Option<T> {
    assert_eq!(size_of::<T>(), size_of::<*mut c_void>());
    // SAFETY: `handle` is a live dlopen handle and `name` is NUL-terminated.
    let found = unsafe { libc::dlsym(handle, name.as_ptr()) };
    // SAFETY: a non-null symbol of the type the caller names.
    (!found.is_null()).then(|| unsafe { std::mem::transmute_copy::<*mut c_void, T>(&found) })
}

fn load() -> Option<Api> {
    let handle = [c"libsecret-1.so.0", c"libsecret-1.so"].into_iter().find_map(|name| {
        // SAFETY: a NUL-terminated library name; the handle is kept for the process.
        let handle = unsafe { libc::dlopen(name.as_ptr(), libc::RTLD_NOW | libc::RTLD_LOCAL) };
        (!handle.is_null()).then_some(handle)
    })?;
    // SAFETY: each type below is the documented C signature of the symbol.
    unsafe {
        Some(Api {
            store: symbol(handle, c"secret_password_storev_sync")?,
            lookup: symbol(handle, c"secret_password_lookupv_sync")?,
            clear: symbol(handle, c"secret_password_clearv_sync")?,
            search: symbol(handle, c"secret_password_searchv_sync"),
            retrievable_attributes: symbol(handle, c"secret_retrievable_get_attributes"),
            password_free: symbol(handle, c"secret_password_free")?,
            hash_table_new: symbol(handle, c"g_hash_table_new")?,
            hash_table_insert: symbol(handle, c"g_hash_table_insert")?,
            hash_table_lookup: symbol(handle, c"g_hash_table_lookup")?,
            hash_table_unref: symbol(handle, c"g_hash_table_unref")?,
            str_hash: symbol(handle, c"g_str_hash")?,
            str_equal: symbol(handle, c"g_str_equal")?,
            list_free_full: symbol(handle, c"g_list_free_full")?,
            object_unref: symbol(handle, c"g_object_unref")?,
            error_free: symbol(handle, c"g_error_free")?,
            secret_error_quark: symbol(handle, c"secret_error_get_quark")?,
            io_error_quark: symbol(handle, c"g_io_error_quark")?,
            dbus_error_quark: symbol(handle, c"g_dbus_error_quark")?,
        })
    }
}

fn api() -> Result<&'static Api, SecretError> {
    static API: OnceLock<Option<Api>> = OnceLock::new();
    API.get_or_init(load).as_ref().ok_or(SecretError::Unavailable("libsecret is not installed"))
}

/// A `GHashTable` of borrowed C strings, unreffed when dropped. The strings
/// must outlive it.
struct Attributes<'a> {
    api: &'a Api,
    table: *mut GHashTable,
}

impl<'a> Attributes<'a> {
    fn new(api: &'a Api, pairs: &[(&CStr, &CStr)]) -> Self {
        // SAFETY: glib's string hash and equality, for C string keys.
        let table = unsafe { (api.hash_table_new)(api.str_hash, api.str_equal) };
        for (name, value) in pairs {
            // SAFETY: the table takes no ownership (no destroy functions); the strings outlive it.
            unsafe { (api.hash_table_insert)(table, name.as_ptr().cast_mut().cast(), value.as_ptr().cast_mut().cast()) };
        }
        Attributes { api, table }
    }
}

impl Drop for Attributes<'_> {
    fn drop(&mut self) {
        // SAFETY: the table this wrapper made, unreffed once.
        unsafe { (self.api.hash_table_unref)(self.table) };
    }
}

/// The C string of `text`, refusing a NUL inside.
fn c_string(text: &str, what: &'static str) -> Result<std::ffi::CString, SecretError> {
    std::ffi::CString::new(text).map_err(|_| SecretError::Invalid(what))
}

/// Takes and frees `error`, classified.
fn classify(api: &Api, error: *mut GError) -> Classified {
    if error.is_null() {
        return Classified::Error(SecretError::Failed(-1));
    }
    // SAFETY: a GError libsecret set; read, then freed once.
    let (domain, code) = unsafe { ((*error).domain, (*error).code) };
    unsafe { (api.error_free)(error) };
    // SAFETY: the quark functions take nothing and only intern a string.
    let domain = unsafe {
        if domain == (api.secret_error_quark)() {
            GErrorDomain::Secret
        } else if domain == (api.io_error_quark)() {
            GErrorDomain::Io
        } else if domain == (api.dbus_error_quark)() {
            GErrorDomain::Dbus
        } else {
            GErrorDomain::Other
        }
    };
    secret_service_error(domain, code)
}

fn failure(api: &Api, error: *mut GError) -> SecretError {
    match classify(api, error) {
        Classified::Error(error) => error,
        Classified::NotFound => SecretError::Failed(0),
    }
}

/// Whether an item for `key` exists, found without unlocking anything: a
/// search without `SECRET_SEARCH_UNLOCK` reads attributes, which a locked
/// item still shows. Lookups and clears answer "nothing" both when there is
/// no item and when its collection stayed locked (a dismissed prompt can
/// come back without a GError), so that answer is checked here before it
/// reads as missing.
fn exists(api: &Api, service: &CStr, key: &CStr) -> Result<bool, SecretError> {
    let Some(search) = api.search else {
        return Err(SecretError::Unavailable("libsecret older than 0.19 cannot tell a missing item from a locked one"));
    };
    let attributes = Attributes::new(api, &[(ATTR_SERVICE, service), (ATTR_KEY, key)]);
    let schema = schema();
    let mut error: *mut GError = ptr::null_mut();
    // SAFETY: valid schema and attributes; SEARCH_ALL alone neither unlocks nor loads secrets.
    let list = unsafe { search(&schema, attributes.table, SEARCH_ALL, ptr::null_mut(), &mut error) };
    if list.is_null() {
        return if error.is_null() {
            Ok(false)
        } else {
            match classify(api, error) {
                Classified::NotFound => Ok(false),
                Classified::Error(error) => Err(error),
            }
        };
    }
    // SAFETY: the list and its items are ours (transfer full), freed once.
    unsafe { (api.list_free_full)(list, api.object_unref) };
    Ok(true)
}

/// What "nothing came back" means for `key`: missing, or there but locked.
fn missing_or_locked(api: &Api, service: &CStr, key: &CStr) -> Result<(), SecretError> {
    if exists(api, service, key)? { Err(SecretError::Locked) } else { Ok(()) }
}

/// The Secret Service store.
pub(crate) struct SecretService;

impl SecretStore for SecretService {
    fn backend(&self) -> Result<Backend, SecretError> {
        api().map(|_| Backend::SecretService)
    }
    fn get(&self, key: &str) -> Result<Option<Vec<u8>>, SecretError> {
        let api = api()?;
        let service = c_string(&service(), "a service with a NUL character")?;
        let key = c_string(key, "a key with a NUL character")?;
        let attributes = Attributes::new(api, &[(ATTR_SERVICE, service.as_c_str()), (ATTR_KEY, key.as_c_str())]);
        let schema = schema();
        let mut error: *mut GError = ptr::null_mut();
        // SAFETY: valid schema and attributes for the call; no cancellable.
        let secret = unsafe { (api.lookup)(&schema, attributes.table, ptr::null_mut(), &mut error) };
        if secret.is_null() {
            if !error.is_null()
                && let Classified::Error(error) = classify(api, error)
            {
                return Err(error);
            }
            return missing_or_locked(api, &service, &key).map(|()| None);
        }
        // SAFETY: a NUL-terminated secret libsecret returned; copied, then zeroed and freed by secret_password_free.
        let value = unsafe { CStr::from_ptr(secret) }.to_bytes().to_vec();
        unsafe { (api.password_free)(secret) };
        Ok(Some(value))
    }

    fn set(&self, key: &str, value: &[u8], _access: Access) -> Result<(), SecretError> {
        if value.contains(&0) {
            return Err(SecretError::Invalid("a value with a NUL character, which the Secret Service cannot keep"));
        }
        let api = api()?;
        let service = c_string(&service(), "a service with a NUL character")?;
        let key = c_string(key, "a key with a NUL character")?;
        let attributes = Attributes::new(api, &[(ATTR_SERVICE, service.as_c_str()), (ATTR_KEY, key.as_c_str())]);
        let schema = schema();
        let mut password = Vec::with_capacity(value.len() + 1);
        password.extend_from_slice(value);
        password.push(0);
        let mut error: *mut GError = ptr::null_mut();
        // SAFETY: valid schema, attributes and NUL-terminated strings for the call; no cancellable.
        let stored = unsafe {
            (api.store)(
                &schema,
                attributes.table,
                COLLECTION_DEFAULT.as_ptr(),
                LABEL.as_ptr(),
                password.as_ptr().cast(),
                ptr::null_mut(),
                &mut error,
            )
        } != 0;
        password.fill(0);
        if stored { Ok(()) } else { Err(failure(api, error)) }
    }

    fn remove(&self, key: &str) -> Result<bool, SecretError> {
        let api = api()?;
        let service = c_string(&service(), "a service with a NUL character")?;
        let key = c_string(key, "a key with a NUL character")?;
        let attributes = Attributes::new(api, &[(ATTR_SERVICE, service.as_c_str()), (ATTR_KEY, key.as_c_str())]);
        let schema = schema();
        let mut error: *mut GError = ptr::null_mut();
        // SAFETY: valid schema and attributes for the call; no cancellable.
        if unsafe { (api.clear)(&schema, attributes.table, ptr::null_mut(), &mut error) } != 0 {
            return Ok(true);
        }
        if !error.is_null()
            && let Classified::Error(error) = classify(api, error)
        {
            return Err(error);
        }
        // FALSE without an error: nothing was removed, which is "missing"
        // only when no item is there.
        missing_or_locked(api, &service, &key).map(|()| false)
    }

    fn keys(&self) -> Result<Vec<String>, SecretError> {
        let api = api()?;
        let (Some(search), Some(attributes_of)) = (api.search, api.retrievable_attributes) else {
            return Err(SecretError::Unavailable("libsecret older than 0.19 cannot list items"));
        };
        let service = c_string(&service(), "a service with a NUL character")?;
        let attributes = Attributes::new(api, &[(ATTR_SERVICE, service.as_c_str())]);
        let schema = schema();
        let mut error: *mut GError = ptr::null_mut();
        // SAFETY: valid schema and attributes; attributes are readable without unlocking, so no prompt is asked for.
        let list = unsafe { search(&schema, attributes.table, SEARCH_ALL, ptr::null_mut(), &mut error) };
        if list.is_null() {
            return if error.is_null() {
                Ok(Vec::new())
            } else {
                match classify(api, error) {
                    Classified::NotFound => Ok(Vec::new()),
                    Classified::Error(error) => Err(error),
                }
            };
        }
        let mut keys = Vec::new();
        let mut node = list;
        while !node.is_null() {
            // SAFETY: a node of the list libsecret returned, alive until it is freed below.
            let item = unsafe { (*node).data };
            if !item.is_null() {
                // SAFETY: a SecretRetrievable; the table is ours (transfer full) and unreffed here.
                let table = unsafe { attributes_of(item) };
                if !table.is_null() {
                    let value = unsafe { (api.hash_table_lookup)(table, ATTR_KEY.as_ptr().cast()) };
                    if !value.is_null()
                        && let Ok(key) = unsafe { CStr::from_ptr(value.cast()) }.to_str()
                    {
                        keys.push(key.to_owned());
                    }
                    unsafe { (api.hash_table_unref)(table) };
                }
            }
            node = unsafe { (*node).next };
        }
        // SAFETY: the list and its items are ours (transfer full), freed once.
        unsafe { (api.list_free_full)(list, api.object_unref) };
        Ok(keys)
    }
}
