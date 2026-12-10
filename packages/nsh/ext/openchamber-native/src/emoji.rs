//! Emoji by shortcode, for the composer's `:` list: gemoji's table
//! (`data/gemoji.tsv`, written by `reference/write-emoji.mjs`), searched as
//! packages/ui's `searchEmoji` does.

use std::sync::OnceLock;

use nsh_core::prelude::*;

/// An emoji the `:` list offers.
#[derive(Clone, Debug, PartialEq, JsObject)]
pub struct EmojiMatch {
    /// The emoji.
    pub emoji: String,
    /// The shortcode the query matched (else its first one).
    pub name: String,
}

struct Entry {
    emoji: &'static str,
    names: Vec<&'static str>,
    tags: Vec<&'static str>,
}

fn table() -> &'static [Entry] {
    static TABLE: OnceLock<Vec<Entry>> = OnceLock::new();
    TABLE.get_or_init(|| {
        include_str!("../data/gemoji.tsv")
            .lines()
            .filter_map(|line| {
                let mut parts = line.split('\t');
                let emoji = parts.next()?;
                let split = |p: Option<&'static str>| -> Vec<&'static str> {
                    p.unwrap_or("").split(',').filter(|s| !s.is_empty()).collect()
                };
                Some(Entry { emoji, names: split(parts.next()), tags: split(parts.next()) })
            })
            .collect()
    })
}

/// Emoji by shortcode.
#[module]
pub struct Emoji;

#[module]
impl Emoji {
    /// The emoji whose shortcodes start with `query`, then those that hold
    /// it, then those with a tag that starts with it: `limit` at most.
    pub fn search(query: String, limit: u32) -> Vec<EmojiMatch> {
        search(&query, limit as usize)
    }

    /// The emoji of shortcode `name`, if one has it.
    pub fn of(name: String) -> Option<String> {
        table().iter().find(|e| e.names.contains(&name.as_str())).map(|e| e.emoji.to_owned())
    }
}

/// The work of [`Emoji::search`].
pub fn search(query: &str, limit: usize) -> Vec<EmojiMatch> {
    let needle = query.to_lowercase();
    let mut ranked: [Vec<EmojiMatch>; 3] = [Vec::new(), Vec::new(), Vec::new()];
    for entry in table() {
        let hit = |name: &&str| EmojiMatch { emoji: entry.emoji.to_owned(), name: (*name).to_owned() };
        if let Some(name) = entry.names.iter().find(|n| n.starts_with(&needle)) {
            ranked[0].push(hit(name));
        } else if let Some(name) = entry.names.iter().find(|n| n.contains(&needle)) {
            ranked[1].push(hit(name));
        } else if entry.tags.iter().any(|t| t.starts_with(&needle))
            && let Some(name) = entry.names.first()
        {
            ranked[2].push(hit(name));
        }
    }
    ranked.into_iter().flatten().take(limit).collect()
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn names_first_then_tags() {
        let found = search("smil", 8);
        assert_eq!(found[0].emoji, "😃");
        assert!(found.iter().all(|m| m.name.contains("smil")));
        assert!(search("happy", 20).iter().any(|m| m.emoji == "😀"));
        assert_eq!(Emoji::of("tada".into()).as_deref(), Some("🎉"));
    }
}
