//! Locale-aware string comparison for `String.prototype.localeCompare` and
//! `Intl.Collator` (`src/host/collator.ts`). QuickJS has no ICU: its
//! `localeCompare` compares code units, so `_x` sorts after `Z` and `numeric`
//! does nothing. Chromium collates with ICU (the locale's tailoring of the
//! root order, tertiary strength, punctuation not ignored, no case-first,
//! numeric runs by value when asked); each platform's own collator stands in
//! for it here:
//!
//! - macOS and iOS: Core Foundation's `CFStringCompareWithOptionsAndLocale`
//!   (ICU underneath), `apple.rs`.
//! - Windows: `CompareStringEx`, `windows.rs`.
//! - Linux and Android: the system ICU through `dlopen`, `icu.rs`.
//!
//! Where a platform has no collator (no ICU on a Linux machine, Android
//! before 12, a page), `open` answers 0 and the JS side keeps the engine's
//! own comparison.

use std::cell::RefCell;
use std::cmp::Ordering;
use std::collections::HashMap;

use nsh_core::prelude::*;

#[cfg(any(target_os = "macos", target_os = "ios"))]
mod apple;
#[cfg(any(target_os = "macos", target_os = "ios"))]
use apple as platform;

#[cfg(windows)]
mod windows;
#[cfg(windows)]
use windows as platform;

#[cfg(any(target_os = "linux", target_os = "android"))]
mod icu;
#[cfg(any(target_os = "linux", target_os = "android"))]
use icu as platform;

#[cfg(not(any(target_os = "macos", target_os = "ios", windows, target_os = "linux", target_os = "android")))]
mod none;
#[cfg(not(any(target_os = "macos", target_os = "ios", windows, target_os = "linux", target_os = "android")))]
use none as platform;

/// `Intl.Collator`'s `sensitivity`: which differences make two strings unequal.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub enum Sensitivity {
    /// Base letters only: `a = á = A`.
    Base,
    /// Base letters and accents: `a ≠ á`, `a = A`.
    Accent,
    /// Base letters and case: `a ≠ A`, `a = á`.
    Case,
    /// Every difference (the default for sorting).
    Variant,
}

impl Sensitivity {
    /// The option's JS value; anything else is `None` (the JS side has
    /// already rejected values `Intl.Collator` rejects).
    pub fn parse(value: &str) -> Option<Self> {
        match value {
            "base" => Some(Self::Base),
            "accent" => Some(Self::Accent),
            "case" => Some(Self::Case),
            "variant" => Some(Self::Variant),
            _ => None,
        }
    }

    /// Whether case differences count.
    pub fn case_sensitive(self) -> bool {
        matches!(self, Self::Case | Self::Variant)
    }

    /// Whether accent (diacritic) differences count.
    pub fn accent_sensitive(self) -> bool {
        matches!(self, Self::Accent | Self::Variant)
    }
}

/// The collation options the app passes.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Hash)]
pub struct Options {
    pub sensitivity: Sensitivity,
    /// Runs of digits compare by value (`file2 < file10`).
    pub numeric: bool,
}

/// A BCP 47 tag reduced to what the platforms take: the language, script and
/// region subtags, `-` separated. Unicode (`-u-`) and private (`-x-`)
/// extensions are dropped, and `und` or an empty tag is the root (`""`).
pub fn locale_base(tag: &str) -> String {
    let mut parts = Vec::new();
    for (index, part) in tag.trim().split(['-', '_']).enumerate() {
        if part.is_empty() || (index > 0 && part.len() == 1) {
            break;
        }
        if !part.chars().all(|c| c.is_ascii_alphanumeric()) {
            break;
        }
        parts.push(part);
    }
    if parts.first().is_none_or(|first| first.eq_ignore_ascii_case("und") || first.eq_ignore_ascii_case("root")) {
        return String::new();
    }
    parts.join("-")
}

fn utf16(text: &str) -> Vec<u16> {
    text.encode_utf16().collect()
}

/// Code-unit order, as QuickJS's own `localeCompare` answers: the last resort
/// when a platform call fails for one pair.
fn code_units(a: &[u16], b: &[u16]) -> Ordering {
    a.cmp(b)
}

struct Collators {
    open: Vec<platform::Collator>,
    by_key: HashMap<(String, Options), u32>,
}

thread_local! {
    static COLLATORS: RefCell<Collators> = RefCell::new(Collators { open: Vec::new(), by_key: HashMap::new() });
}

/// A collator for `locale` (a BCP 47 tag, `""` for the platform's default)
/// and `options`: its handle, or 0 when this platform has none.
pub fn open(locale: &str, options: Options) -> u32 {
    let base = locale_base(locale);
    COLLATORS.with_borrow_mut(|collators| {
        if let Some(handle) = collators.by_key.get(&(base.clone(), options)) {
            return *handle;
        }
        let Some(collator) = platform::Collator::new(&base, options) else {
            return 0;
        };
        collators.open.push(collator);
        let handle = u32::try_from(collators.open.len()).unwrap_or(0);
        if handle != 0 {
            collators.by_key.insert((base, options), handle);
        }
        handle
    })
}

/// `a` against `b` under the collator `handle` opened; code-unit order for an
/// unknown handle.
pub fn compare(handle: u32, a: &str, b: &str) -> Ordering {
    let (a, b) = (utf16(a), utf16(b));
    COLLATORS.with_borrow(|collators| {
        let collator = handle.checked_sub(1).and_then(|index| collators.open.get(index as usize));
        match collator {
            Some(collator) => collator.compare(&a, &b).unwrap_or_else(|| code_units(&a, &b)),
            None => code_units(&a, &b),
        }
    })
}

/// Gives `String.prototype.localeCompare` this platform's collator through
/// nsh-js's hook (`patches/nsh-js-locale-compare-hook.patch`, feature
/// `locale-compare-hook`). `native()` calls it, and every runner NSH
/// generates calls `native()` in `main`, before it starts a runtime; the
/// hook is read at each call, so a later registration would still serve
/// later calls. Where this platform has no collator for a locale (no ICU),
/// the hook declines and the engine compares.
#[cfg(all(
    feature = "locale-compare-hook",
    any(target_os = "macos", target_os = "ios", windows, target_os = "linux", target_os = "android")
))]
pub fn register() {
    use nsh_js::Sensitivity as Asked;
    nsh_js::set_collator(Some(std::sync::Arc::new(
        |a: &str, b: &str, locale: Option<&str>, sensitivity: Asked, numeric: bool| {
            let sensitivity = match sensitivity {
                Asked::Base => Sensitivity::Base,
                Asked::Accent => Sensitivity::Accent,
                Asked::Case => Sensitivity::Case,
                Asked::Variant => Sensitivity::Variant,
            };
            let handle = open(locale.unwrap_or(""), Options { sensitivity, numeric });
            (handle != 0).then(|| compare(handle, a, b))
        },
    )));
}

/// Without the hook (the patch is not applied, or a page): nothing to give,
/// and `localeCompare` stays the engine's.
#[cfg(not(all(
    feature = "locale-compare-hook",
    any(target_os = "macos", target_os = "ios", windows, target_os = "linux", target_os = "android")
)))]
pub fn register() {}

fn sign(ordering: Ordering) -> i32 {
    match ordering {
        Ordering::Less => -1,
        Ordering::Equal => 0,
        Ordering::Greater => 1,
    }
}

/// The platform's collator, as `src/host/collator.ts` calls it.
#[module]
pub struct Collation;

#[module]
impl Collation {
    /// A collator for `locale` (BCP 47, `""` for the system's) with
    /// `sensitivity` (`base`, `accent`, `case`, `variant`) and `numeric`:
    /// a handle for `compare`, or 0 when this platform has no collator or the
    /// sensitivity is unknown, and the caller keeps the engine's comparison.
    pub fn open(locale: String, sensitivity: String, numeric: bool) -> u32 {
        match Sensitivity::parse(&sensitivity) {
            Some(sensitivity) => open(&locale, Options { sensitivity, numeric }),
            None => 0,
        }
    }

    /// -1, 0 or 1: `a` before, equal to or after `b` under the collator `handle`.
    pub fn compare(handle: u32, a: String, b: String) -> i32 {
        sign(compare(handle, &a, &b))
    }

    /// Which collator this platform uses (`core-foundation`,
    /// `compare-string-ex`, `icu`), or `""` when there is none.
    pub fn backend() -> String {
        platform::name().to_owned()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn parses_the_sensitivities_intl_takes() {
        assert_eq!(Sensitivity::parse("base"), Some(Sensitivity::Base));
        assert_eq!(Sensitivity::parse("accent"), Some(Sensitivity::Accent));
        assert_eq!(Sensitivity::parse("case"), Some(Sensitivity::Case));
        assert_eq!(Sensitivity::parse("variant"), Some(Sensitivity::Variant));
        assert_eq!(Sensitivity::parse("Base"), None);
        assert_eq!(Sensitivity::parse(""), None);
    }

    #[test]
    fn sensitivity_says_which_differences_count() {
        let levels = [Sensitivity::Base, Sensitivity::Accent, Sensitivity::Case, Sensitivity::Variant]
            .map(|s| (s.accent_sensitive(), s.case_sensitive()));
        assert_eq!(levels, [(false, false), (true, false), (false, true), (true, true)]);
    }

    #[test]
    fn reduces_a_tag_to_language_script_and_region() {
        assert_eq!(locale_base("uk-UA"), "uk-UA");
        assert_eq!(locale_base("uk_UA"), "uk-UA");
        assert_eq!(locale_base("zh-Hant-TW"), "zh-Hant-TW");
        assert_eq!(locale_base("de-DE-u-co-phonebk"), "de-DE");
        assert_eq!(locale_base("en-x-private"), "en");
        assert_eq!(locale_base("und"), "");
        assert_eq!(locale_base(""), "");
        assert_eq!(locale_base(" fr "), "fr");
    }

    #[test]
    fn an_unknown_handle_compares_code_units() {
        assert_eq!(Collation::compare(0, "a".into(), "B".into()), 1);
        assert_eq!(Collation::compare(u32::MAX, "B".into(), "a".into()), -1);
        assert_eq!(Collation::compare(0, "x".into(), "x".into()), 0);
    }

    #[test]
    fn an_unknown_sensitivity_opens_nothing() {
        assert_eq!(Collation::open(String::new(), "loose".into(), false), 0);
    }

    #[test]
    fn the_same_locale_and_options_share_a_handle() {
        let options = Options { sensitivity: Sensitivity::Base, numeric: true };
        let first = open("en-US-u-kn-true", options);
        assert_eq!(open("en-US", options), first);
        if first != 0 {
            assert_ne!(open("en-US", Options { numeric: false, ..options }), first);
        }
    }

    /// What every platform collator must agree with Chromium on. Runs where
    /// the platform has one; `none` skips it.
    #[test]
    fn collates_as_chromium_on_the_basics() {
        let variant = open("en-US", Options { sensitivity: Sensitivity::Variant, numeric: false });
        if variant == 0 {
            return;
        }
        let order = |a: &str, b: &str| compare(variant, a, b);
        assert_eq!(order("a", "B"), Ordering::Less);
        assert_eq!(order("a", "A"), Ordering::Less);
        assert_eq!(order("_x", "a"), Ordering::Less);
        assert_eq!(order("résumé", "resume"), Ordering::Greater);
        assert_eq!(order("file10", "file2"), Ordering::Less);
        assert_eq!(order("ґ", "д"), Ordering::Less);
        assert_eq!(order("x", "x"), Ordering::Equal);

        let base = open("en-US", Options { sensitivity: Sensitivity::Base, numeric: true });
        let loose = |a: &str, b: &str| compare(base, a, b);
        assert_eq!(loose("a", "A"), Ordering::Equal);
        assert_eq!(loose("resume", "Résumé"), Ordering::Equal);
        assert_eq!(loose("file2", "file10"), Ordering::Less);
        assert_eq!(loose("a", "b"), Ordering::Less);
    }
}
