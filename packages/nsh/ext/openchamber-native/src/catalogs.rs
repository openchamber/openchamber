//! The texts of the interface, held once for all windows of the app (`src/lib/i18n`).

use std::collections::BTreeMap;
use std::sync::{LazyLock, PoisonError, RwLock};

use nsh_core::prelude::*;

use crate::packed::Packed;

/// Written by `tools/i18n/codegen.mjs`. In the program, because a window needs English before it can read a file.
const ENGLISH: &str = include_str!(concat!(env!("CARGO_MANIFEST_DIR"), "/../../src/lib/i18n/catalogs/en.json"));

/// English by `en`, and every other language a window has shown by where its catalog was read from.
static LANGUAGES: LazyLock<RwLock<BTreeMap<String, Packed>>> =
    LazyLock::new(|| RwLock::new([("en".to_owned(), read(ENGLISH).unwrap_or_default())].into()));

/// The texts of a catalog, a JSON object of texts by key.
fn read(catalog: &str) -> Result<Packed, String> {
    serde_json::from_str(catalog).map(Packed::new).map_err(|error| error.to_string())
}

fn language<T>(source: &str, read: impl FnOnce(&Packed) -> T) -> Option<T> {
    LANGUAGES.read().unwrap_or_else(PoisonError::into_inner).get(source).map(read)
}

/// The languages held for all windows, each by the source of its catalog; English by `en`.
#[module]
pub struct Catalogs;

#[module]
impl Catalogs {
    /// The English catalog as written: a web page reads it once and keeps the texts itself.
    pub fn english() -> String {
        ENGLISH.to_owned()
    }

    pub fn has(source: String) -> bool {
        language(&source, |_| ()).is_some()
    }

    /// Holds the catalog read from `source`. Throws when it is none.
    pub fn keep(source: String, catalog: String) -> Result<(), String> {
        let texts = read(&catalog)?;
        LANGUAGES.write().unwrap_or_else(PoisonError::into_inner).insert(source, texts);
        Ok(())
    }

    pub fn keys(source: String) -> Vec<String> {
        language(&source, Packed::keys).unwrap_or_default()
    }

    pub fn text(source: String, key: String) -> Option<String> {
        language(&source, |texts| texts.get(&key).map(str::to_owned)).flatten()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn text(source: &str, key: &str) -> Option<String> {
        Catalogs::text(source.to_owned(), key.to_owned())
    }

    #[test]
    fn keeps_languages_beside_each_other() {
        assert!(Catalogs::keep("uk.json".to_owned(), "[]".to_owned()).is_err());
        assert!(!Catalogs::has("uk.json".to_owned()));
        Catalogs::keep("uk.json".to_owned(), r#"{"b":"Так","a":"Ні"}"#.to_owned()).unwrap();
        Catalogs::keep("de.json".to_owned(), r#"{"b":"Ja"}"#.to_owned()).unwrap();
        assert!(Catalogs::has("uk.json".to_owned()));
        assert_eq!(Catalogs::keys("uk.json".to_owned()), ["a", "b"]);
        assert_eq!((text("uk.json", "b").as_deref(), text("uk.json", "c")), (Some("Так"), None));
        assert_eq!((text("de.json", "b").as_deref(), text("de.json", "a")), (Some("Ja"), None));
    }

    #[test]
    fn has_english_from_the_start() {
        let keys = Catalogs::keys("en".to_owned());
        assert!(keys.len() > 1000 && keys.iter().all(|key| text("en", key).is_some()));
        assert_eq!(text("en", "chat.promptHistorySearch.title").as_deref(), Some("Search prompt history"));
    }
}
