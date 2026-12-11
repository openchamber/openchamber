//! Linux and Android: the system's ICU, loaded at run time, with the
//! attributes V8 gives an `Intl.Collator` (`js-collator.cc`): strength by
//! sensitivity (`case` is primary with the case level on), numeric collation
//! per option, normalization on so canonically equivalent strings compare
//! equal. Punctuation stays non-ignorable and case-first off, ICU's defaults,
//! as in Chromium; the result differs from Chromium only where the system's
//! ICU and CLDR versions differ from the ones Chromium bundles.
//!
//! Linux: `libicui18n.so` (the development link) or `libicui18n.so.<major>`,
//! whose functions carry the major version (`ucol_open_74`); the version is
//! probed. Android 12 (API 31) and later: the NDK's `libicu.so`, unversioned.
//! Without ICU `open` answers 0 and the JS side keeps the engine's comparison.

use std::cmp::Ordering;
use std::ffi::{CString, c_char, c_void};
use std::ptr;
use std::sync::OnceLock;

use libloading::Library;

use super::{Options, Sensitivity};

pub fn name() -> &'static str {
    if icu().is_some() { "icu" } else { "" }
}

type UErrorCode = i32;
type OpenFn = unsafe extern "C" fn(*const c_char, *mut UErrorCode) -> *mut c_void;
type CloseFn = unsafe extern "C" fn(*mut c_void);
type SetAttributeFn = unsafe extern "C" fn(*mut c_void, i32, i32, *mut UErrorCode);
type StrcollFn = unsafe extern "C" fn(*const c_void, *const u16, i32, *const u16, i32) -> i32;

// `UColAttribute` and `UColAttributeValue` (ucol.h), stable across ICU versions.
pub const UCOL_CASE_LEVEL: i32 = 3;
pub const UCOL_NORMALIZATION_MODE: i32 = 4;
pub const UCOL_STRENGTH: i32 = 5;
pub const UCOL_NUMERIC_COLLATION: i32 = 7;
pub const UCOL_PRIMARY: i32 = 0;
pub const UCOL_SECONDARY: i32 = 1;
pub const UCOL_TERTIARY: i32 = 2;
pub const UCOL_OFF: i32 = 16;
pub const UCOL_ON: i32 = 17;

/// The attributes to set for `options`, in order.
pub fn attributes(options: Options) -> [(i32, i32); 4] {
    let (strength, case_level) = match options.sensitivity {
        Sensitivity::Base => (UCOL_PRIMARY, UCOL_OFF),
        Sensitivity::Accent => (UCOL_SECONDARY, UCOL_OFF),
        Sensitivity::Case => (UCOL_PRIMARY, UCOL_ON),
        Sensitivity::Variant => (UCOL_TERTIARY, UCOL_OFF),
    };
    [
        (UCOL_STRENGTH, strength),
        (UCOL_CASE_LEVEL, case_level),
        (UCOL_NUMERIC_COLLATION, if options.numeric { UCOL_ON } else { UCOL_OFF }),
        (UCOL_NORMALIZATION_MODE, UCOL_ON),
    ]
}

/// An ICU locale id: `uk-UA` → `uk_UA`; `""` stays (ICU's default locale).
pub fn icu_locale(locale: &str) -> String {
    locale.replace('-', "_")
}

struct Icu {
    _library: Library,
    open: OpenFn,
    close: CloseFn,
    set_attribute: SetAttributeFn,
    strcoll: StrcollFn,
}

const OLDEST: u32 = 44;
const NEWEST: u32 = 99;

#[cfg(target_os = "android")]
fn libraries() -> Vec<(String, Option<u32>)> {
    vec![("libicu.so".to_owned(), None)]
}

#[cfg(not(target_os = "android"))]
fn libraries() -> Vec<(String, Option<u32>)> {
    let mut names = vec![("libicui18n.so".to_owned(), None)];
    names.extend((OLDEST..=NEWEST).rev().map(|major| (format!("libicui18n.so.{major}"), Some(major))));
    names
}

/// The symbol suffixes to try: the library's own major first, then none,
/// then every major.
fn suffixes(major: Option<u32>) -> Vec<String> {
    let mut suffixes: Vec<String> = major.map(|m| format!("_{m}")).into_iter().collect();
    suffixes.push(String::new());
    suffixes.extend((OLDEST..=NEWEST).rev().map(|m| format!("_{m}")));
    suffixes
}

fn load(library: Library, major: Option<u32>) -> Option<Icu> {
    for suffix in suffixes(major) {
        let symbol = |name: &str| format!("{name}{suffix}\0").into_bytes();
        // SAFETY: the signatures are ICU's C API (ucol.h); the pointers are
        // copied out and stay valid while `library`, kept beside them, is loaded.
        let found = unsafe {
            let Ok(open) = library.get::<OpenFn>(&symbol("ucol_open")) else { continue };
            (|| {
                Some((
                    *open,
                    *library.get::<CloseFn>(&symbol("ucol_close")).ok()?,
                    *library.get::<SetAttributeFn>(&symbol("ucol_setAttribute")).ok()?,
                    *library.get::<StrcollFn>(&symbol("ucol_strcoll")).ok()?,
                ))
            })()
        };
        if let Some((open, close, set_attribute, strcoll)) = found {
            return Some(Icu { _library: library, open, close, set_attribute, strcoll });
        }
    }
    None
}

fn icu() -> Option<&'static Icu> {
    static ICU: OnceLock<Option<Icu>> = OnceLock::new();
    ICU.get_or_init(|| {
        libraries().into_iter().find_map(|(name, major)| {
            // SAFETY: loading the system's ICU runs only its own initializers.
            let library = unsafe { Library::new(&name) }.ok()?;
            load(library, major)
        })
    })
    .as_ref()
}

pub struct Collator {
    icu: &'static Icu,
    collator: *mut c_void,
}

impl Drop for Collator {
    fn drop(&mut self) {
        // SAFETY: `collator` came from `ucol_open` and is closed once.
        unsafe { (self.icu.close)(self.collator) };
    }
}

impl Collator {
    pub fn new(locale: &str, options: Options) -> Option<Self> {
        let icu = icu()?;
        let id = CString::new(icu_locale(locale)).ok()?;
        let mut status: UErrorCode = 0;
        let id = if locale.is_empty() { ptr::null() } else { id.as_ptr() };
        // SAFETY: `id` is null (the default locale) or a NUL-terminated id alive for the call.
        let collator = unsafe { (icu.open)(id, &mut status) };
        if collator.is_null() || status > 0 {
            return None;
        }
        let collator = Self { icu, collator };
        for (attribute, value) in attributes(options) {
            // SAFETY: a live collator and a valid status pointer.
            unsafe { (icu.set_attribute)(collator.collator, attribute, value, &mut status) };
            if status > 0 {
                return None;
            }
        }
        Some(collator)
    }

    /// `a` against `b`; `None` for strings longer than ICU takes.
    pub fn compare(&self, a: &[u16], b: &[u16]) -> Option<Ordering> {
        let (a_len, b_len) = (i32::try_from(a.len()).ok()?, i32::try_from(b.len()).ok()?);
        // SAFETY: a live collator; both strings are valid for the lengths given.
        let result = unsafe { (self.icu.strcoll)(self.collator, a.as_ptr(), a_len, b.as_ptr(), b_len) };
        Some(result.cmp(&0))
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(sensitivity: Sensitivity, numeric: bool) -> [(i32, i32); 4] {
        attributes(Options { sensitivity, numeric })
    }

    #[test]
    fn maps_each_sensitivity_as_v8_does() {
        let strength_and_case = |s| {
            let set = with(s, false);
            (set[0], set[1])
        };
        assert_eq!(strength_and_case(Sensitivity::Base), ((UCOL_STRENGTH, UCOL_PRIMARY), (UCOL_CASE_LEVEL, UCOL_OFF)));
        assert_eq!(strength_and_case(Sensitivity::Accent), ((UCOL_STRENGTH, UCOL_SECONDARY), (UCOL_CASE_LEVEL, UCOL_OFF)));
        assert_eq!(strength_and_case(Sensitivity::Case), ((UCOL_STRENGTH, UCOL_PRIMARY), (UCOL_CASE_LEVEL, UCOL_ON)));
        assert_eq!(strength_and_case(Sensitivity::Variant), ((UCOL_STRENGTH, UCOL_TERTIARY), (UCOL_CASE_LEVEL, UCOL_OFF)));
    }

    #[test]
    fn numeric_turns_numeric_collation_on_and_normalization_stays_on() {
        assert_eq!(with(Sensitivity::Base, true)[2], (UCOL_NUMERIC_COLLATION, UCOL_ON));
        assert_eq!(with(Sensitivity::Base, false)[2], (UCOL_NUMERIC_COLLATION, UCOL_OFF));
        assert_eq!(with(Sensitivity::Variant, false)[3], (UCOL_NORMALIZATION_MODE, UCOL_ON));
    }

    #[test]
    fn writes_icu_locale_ids() {
        assert_eq!(icu_locale("uk-UA"), "uk_UA");
        assert_eq!(icu_locale("zh-Hant-TW"), "zh_Hant_TW");
        assert_eq!(icu_locale(""), "");
    }

    #[test]
    fn tries_the_library_major_first() {
        let tried = suffixes(Some(74));
        assert_eq!(&tried[..2], ["_74".to_owned(), String::new()]);
        assert!(tried.contains(&"_44".to_owned()));
    }
}
