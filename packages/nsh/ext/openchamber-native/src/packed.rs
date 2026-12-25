//! Many small texts by key, held as one text that all windows of the app share.
//! Each window runs its own JS, where every text costs an object property and a string of its own.

use std::collections::BTreeMap;

/// Keys and values one after the other, in the order of the keys.
#[derive(Debug, Default, PartialEq)]
pub struct Packed {
    text: Box<str>,
    /// Where each key ends in `text`, and where its value ends.
    ends: Box<[(u32, u32)]>,
}

impl Packed {
    pub fn new(all: BTreeMap<String, String>) -> Self {
        let mut text = String::with_capacity(all.iter().map(|(key, value)| key.len() + value.len()).sum());
        let mut ends = Vec::with_capacity(all.len());
        let end = |text: &str| u32::try_from(text.len()).unwrap_or(u32::MAX);
        for (key, value) in all {
            text.push_str(&key);
            let key_end = end(&text);
            text.push_str(&value);
            ends.push((key_end, end(&text)));
        }
        Self { text: text.into(), ends: ends.into() }
    }

    fn at(&self, index: usize) -> (&str, &str) {
        let start = index.checked_sub(1).map_or(0, |before| self.ends[before].1);
        let (key_end, end) = self.ends[index];
        (&self.text[start as usize..key_end as usize], &self.text[key_end as usize..end as usize])
    }

    pub fn get(&self, key: &str) -> Option<&str> {
        let (mut low, mut high) = (0, self.ends.len());
        while low < high {
            let middle = usize::midpoint(low, high);
            let (found, value) = self.at(middle);
            match found.cmp(key) {
                std::cmp::Ordering::Equal => return Some(value),
                std::cmp::Ordering::Less => low = middle + 1,
                std::cmp::Ordering::Greater => high = middle,
            }
        }
        None
    }

    pub fn keys(&self) -> Vec<String> {
        (0..self.len()).map(|index| self.at(index).0.to_owned()).collect()
    }

    pub fn len(&self) -> usize {
        self.ends.len()
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn finds_every_value_by_its_key() {
        let all: BTreeMap<String, String> = (0..200).map(|n| (format!("p{}/м{n}", n % 7), format!("{{\"n\":{n}}}"))).collect();
        let kept = Packed::new(all.clone());
        for (key, value) in &all {
            assert_eq!(kept.get(key), Some(value.as_str()));
        }
        assert_eq!(kept.get("p0/"), None);
        assert_eq!(kept.get("z"), None);
        assert_eq!(kept.keys(), all.into_keys().collect::<Vec<_>>());
        assert_eq!(Packed::default().get(""), None);
    }
}
