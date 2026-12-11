//! macOS and iOS: `CFStringCompareWithOptionsAndLocale`. Core Foundation
//! collates with ICU, with punctuation not ignored (`UCOL_NON_IGNORABLE`),
//! as Chromium does: it compares at primary strength first, then at secondary
//! strength with the case level on (lowercase first), unless the flags drop
//! case or accents (`CFStringUtilities.c`, `__CompareTextDefault`).
//!
//! `kCFCompareNonliteral` is always set: without it Core Foundation orders a
//! precomposed `é` and `e` + U+0301 apart, which ICU and Chromium count as
//! equal. Known differences from Chromium: Core Foundation has no tertiary
//! pass beyond case, so at `variant` it counts `ａ` (full width) equal to `a`
//! and `①` equal to `1` where Chromium tells them apart; its locale data is
//! the system's ICU, not the one Chromium bundles.

use std::cmp::Ordering;
use std::ptr;

use core_foundation_sys::base::{CFRange, CFRelease, CFTypeRef, kCFAllocatorNull};
use core_foundation_sys::locale::{CFLocaleCopyCurrent, CFLocaleCreate, CFLocaleRef, __CFLocale};
use core_foundation_sys::string::{
    __CFString, CFStringCompareFlags, CFStringCompareWithOptionsAndLocale, CFStringCreateWithCharactersNoCopy, CFStringRef,
    kCFCompareCaseInsensitive, kCFCompareDiacriticInsensitive, kCFCompareNonliteral, kCFCompareNumerically,
    kCFCompareWidthInsensitive,
};

use super::{Options, Sensitivity};

pub fn name() -> &'static str {
    "core-foundation"
}

/// The comparison flags for `options`.
pub fn flags(options: Options) -> CFStringCompareFlags {
    let mut flags = kCFCompareNonliteral;
    if !options.sensitivity.case_sensitive() {
        flags |= kCFCompareCaseInsensitive;
    }
    if !options.sensitivity.accent_sensitive() {
        flags |= kCFCompareDiacriticInsensitive;
    }
    // Width is a tertiary difference: only `variant` keeps it.
    if options.sensitivity != Sensitivity::Variant {
        flags |= kCFCompareWidthInsensitive;
    }
    if options.numeric {
        flags |= kCFCompareNumerically;
    }
    flags
}

/// A CF object released when dropped.
struct Owned<T>(*const T);

impl<T> Drop for Owned<T> {
    fn drop(&mut self) {
        if !self.0.is_null() {
            // SAFETY: the pointer came from a CF Create/Copy call and is released once.
            unsafe { CFRelease(self.0 as CFTypeRef) };
        }
    }
}

/// A CFString over `text` without copying it; it must not outlive `text`.
fn borrowed_string(text: &[u16]) -> Option<Owned<__CFString>> {
    let length = isize::try_from(text.len()).ok()?;
    // SAFETY: `text` is valid for `length` units, and kCFAllocatorNull keeps
    // CF from freeing it; the caller drops the string before `text`.
    let string: CFStringRef = unsafe { CFStringCreateWithCharactersNoCopy(ptr::null(), text.as_ptr(), length, kCFAllocatorNull) };
    (!string.is_null()).then_some(Owned(string))
}

pub struct Collator {
    locale: Owned<__CFLocale>,
    flags: CFStringCompareFlags,
}

impl Collator {
    pub fn new(locale: &str, options: Options) -> Option<Self> {
        let locale: CFLocaleRef = if locale.is_empty() {
            // SAFETY: a Copy call; `Owned` releases it.
            unsafe { CFLocaleCopyCurrent() }
        } else {
            let id: Vec<u16> = locale.encode_utf16().collect();
            let id = borrowed_string(&id)?;
            // SAFETY: `id` is a valid CFString for the call; CFLocaleCreate copies what it keeps.
            let created = unsafe { CFLocaleCreate(ptr::null(), id.0) };
            if created.is_null() {
                // SAFETY: as above.
                unsafe { CFLocaleCopyCurrent() }
            } else {
                created
            }
        };
        (!locale.is_null()).then(|| Self { locale: Owned(locale), flags: flags(options) })
    }

    /// `a` against `b`; `None` when CF could not take the strings.
    pub fn compare(&self, a: &[u16], b: &[u16]) -> Option<Ordering> {
        let first = borrowed_string(a)?;
        let second = borrowed_string(b)?;
        let range = CFRange { location: 0, length: isize::try_from(a.len()).ok()? };
        // SAFETY: both strings and the locale are live CF objects for the call.
        let result = unsafe { CFStringCompareWithOptionsAndLocale(first.0, second.0, range, self.flags, self.locale.0) };
        Some(result.into())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(sensitivity: Sensitivity, numeric: bool) -> CFStringCompareFlags {
        flags(Options { sensitivity, numeric })
    }

    #[test]
    fn maps_each_sensitivity_to_cf_flags() {
        assert_eq!(with(Sensitivity::Variant, false), kCFCompareNonliteral);
        assert_eq!(with(Sensitivity::Accent, false), kCFCompareNonliteral | kCFCompareCaseInsensitive | kCFCompareWidthInsensitive);
        assert_eq!(with(Sensitivity::Case, false), kCFCompareNonliteral | kCFCompareDiacriticInsensitive | kCFCompareWidthInsensitive);
        assert_eq!(
            with(Sensitivity::Base, false),
            kCFCompareNonliteral | kCFCompareCaseInsensitive | kCFCompareDiacriticInsensitive | kCFCompareWidthInsensitive
        );
    }

    #[test]
    fn numeric_adds_numerically() {
        assert_eq!(with(Sensitivity::Variant, true), kCFCompareNonliteral | kCFCompareNumerically);
        assert_eq!(with(Sensitivity::Base, true) & kCFCompareNumerically, kCFCompareNumerically);
    }

    #[test]
    fn compares_ukrainian_by_its_alphabet() {
        let collator = Collator::new("uk-UA", Options { sensitivity: Sensitivity::Variant, numeric: false }).unwrap();
        let order = |a: &str, b: &str| collator.compare(&a.encode_utf16().collect::<Vec<_>>(), &b.encode_utf16().collect::<Vec<_>>());
        assert_eq!(order("ґанок", "дах"), Some(Ordering::Less));
        assert_eq!(order("є", "ж"), Some(Ordering::Less));
        assert_eq!(order("і", "ї"), Some(Ordering::Less));
        assert_eq!(order("ї", "й"), Some(Ordering::Less));
    }
}
