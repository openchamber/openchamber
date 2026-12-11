//! Windows: `CompareStringEx` with the locale's linguistic sort.
//!
//! `SORT_STRINGSORT` is always set, so hyphens and apostrophes count as
//! symbols instead of being skipped (Windows' default word sort), as ICU's
//! non-ignorable punctuation does. Case and accents are dropped with the
//! `LINGUISTIC_*` flags, which keep letters a language treats as its own
//! (`й`, Swedish `å`) apart, as ICU's primary strength does; width and kana
//! type, tertiary differences in ICU, count only at `variant`.
//!
//! Known differences from Chromium: Windows sorts with its own NLS tables,
//! not CLDR's, so symbols order among themselves differently (where `_`, `-`,
//! `.` and `~` fall relative to each other) and some scripts tailor
//! differently; equal-at-`base` can differ for rare letters.

use std::cmp::Ordering;
use std::ptr;

use windows_sys::Win32::Globalization::{
    COMPARE_STRING_FLAGS, CSTR_EQUAL, CSTR_GREATER_THAN, CSTR_LESS_THAN, CompareStringEx, IsValidLocaleName,
    LINGUISTIC_IGNORECASE, LINGUISTIC_IGNOREDIACRITIC, NORM_IGNOREKANATYPE, NORM_IGNOREWIDTH, SORT_DIGITSASNUMBERS,
    SORT_STRINGSORT,
};

use super::{Options, Sensitivity};

pub fn name() -> &'static str {
    "compare-string-ex"
}

/// The comparison flags for `options`.
pub fn flags(options: Options) -> COMPARE_STRING_FLAGS {
    let mut flags = SORT_STRINGSORT;
    if !options.sensitivity.case_sensitive() {
        flags |= LINGUISTIC_IGNORECASE;
    }
    if !options.sensitivity.accent_sensitive() {
        flags |= LINGUISTIC_IGNOREDIACRITIC;
    }
    if options.sensitivity != Sensitivity::Variant {
        flags |= NORM_IGNOREWIDTH | NORM_IGNOREKANATYPE;
    }
    if options.numeric {
        flags |= SORT_DIGITSASNUMBERS;
    }
    flags
}

fn wide(text: &str) -> Vec<u16> {
    text.encode_utf16().chain(Some(0)).collect()
}

fn valid(name: &[u16]) -> bool {
    // SAFETY: `name` is NUL-terminated.
    unsafe { IsValidLocaleName(name.as_ptr()) != 0 }
}

/// The locale name Windows knows: the tag, else its language, else `None`
/// (the user's default locale).
fn locale_name(locale: &str) -> Option<Vec<u16>> {
    if locale.is_empty() {
        return None;
    }
    let language = locale.split('-').next().unwrap_or(locale);
    [locale, language].into_iter().map(wide).find(|name| valid(name))
}

pub struct Collator {
    locale: Option<Vec<u16>>,
    flags: COMPARE_STRING_FLAGS,
}

impl Collator {
    pub fn new(locale: &str, options: Options) -> Option<Self> {
        Some(Self { locale: locale_name(locale), flags: flags(options) })
    }

    /// `a` against `b`; `None` when Windows refused the call.
    pub fn compare(&self, a: &[u16], b: &[u16]) -> Option<Ordering> {
        let (a_len, b_len) = (i32::try_from(a.len()).ok()?, i32::try_from(b.len()).ok()?);
        let locale = self.locale.as_ref().map_or(ptr::null(), |name| name.as_ptr());
        // SAFETY: the locale is NUL-terminated or null (the user's default),
        // and both strings are valid for the lengths given.
        let result = unsafe { CompareStringEx(locale, self.flags, a.as_ptr(), a_len, b.as_ptr(), b_len, ptr::null(), ptr::null(), 0) };
        match result {
            CSTR_LESS_THAN => Some(Ordering::Less),
            CSTR_EQUAL => Some(Ordering::Equal),
            CSTR_GREATER_THAN => Some(Ordering::Greater),
            _ => None,
        }
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn with(sensitivity: Sensitivity, numeric: bool) -> COMPARE_STRING_FLAGS {
        flags(Options { sensitivity, numeric })
    }

    #[test]
    fn maps_each_sensitivity_to_windows_flags() {
        let loose = NORM_IGNOREWIDTH | NORM_IGNOREKANATYPE;
        assert_eq!(with(Sensitivity::Variant, false), SORT_STRINGSORT);
        assert_eq!(with(Sensitivity::Accent, false), SORT_STRINGSORT | LINGUISTIC_IGNORECASE | loose);
        assert_eq!(with(Sensitivity::Case, false), SORT_STRINGSORT | LINGUISTIC_IGNOREDIACRITIC | loose);
        assert_eq!(with(Sensitivity::Base, false), SORT_STRINGSORT | LINGUISTIC_IGNORECASE | LINGUISTIC_IGNOREDIACRITIC | loose);
    }

    #[test]
    fn numeric_adds_digits_as_numbers() {
        assert_eq!(with(Sensitivity::Variant, true), SORT_STRINGSORT | SORT_DIGITSASNUMBERS);
        assert_eq!(with(Sensitivity::Base, true) & SORT_DIGITSASNUMBERS, SORT_DIGITSASNUMBERS);
    }

    #[test]
    fn names_a_known_locale_and_leaves_the_root_to_the_default() {
        assert_eq!(locale_name(""), None);
        assert_eq!(locale_name("uk-UA"), Some(wide("uk-UA")));
    }
}
