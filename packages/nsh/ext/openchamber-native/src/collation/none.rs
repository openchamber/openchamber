//! A platform without a collator: `open` answers 0, and the JS side keeps
//! the engine's own comparison.

use std::cmp::Ordering;

use super::Options;

pub fn name() -> &'static str {
    ""
}

/// Never made: there is no collator here.
pub enum Collator {}

impl Collator {
    pub fn new(_locale: &str, _options: Options) -> Option<Self> {
        None
    }

    pub fn compare(&self, _a: &[u16], _b: &[u16]) -> Option<Ordering> {
        match *self {}
    }
}
