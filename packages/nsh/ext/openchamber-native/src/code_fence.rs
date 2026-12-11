//! The colors of the code in the prompt's fences: what each piece of it is,
//! as packages/ui's `composerCodeHighlight.ts` tells it from a Lezer tree.
//! Here syntect reads it (NSH's editors' syntaxes), so a piece can differ
//! where the two read a language differently.
//!
//! The prompt is read on every key, and a fence in it line by line: the
//! blocks read last are kept, and after an edit a block is read from the
//! first line that changed to the line where reading stands as it stood
//! before.

use std::{cell::RefCell, ops::Range};

use nsh_base::CodeScopes;

/// What a piece of code is.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub(crate) enum Code {
    Keyword,
    String,
    Number,
    Comment,
    Function,
    Type,
    Variable,
    Operator,
}

/// Code longer than this is not colored.
pub(crate) const MAX_LENGTH: usize = 20_000;
/// The blocks kept.
const MAX_BLOCKS: usize = 8;

struct Line {
    text: String,
    pieces: Vec<(Range<usize>, Code)>,
    /// Where reading stands after it.
    after: CodeScopes,
}

struct Block {
    syntax: &'static str,
    lines: Vec<Line>,
}

thread_local! {
    /// The blocks read last, the latest at the end.
    static BLOCKS: RefCell<Vec<Block>> = const { RefCell::new(Vec::new()) };
}

/// The syntax of a fence marked `info`, for the languages packages/ui's
/// `codeBlockLanguageResolver` has at once; it colors no other.
pub(crate) fn syntax(info: &str) -> Option<&'static str> {
    Some(match info.to_lowercase().as_str() {
        "bash" | "sh" | "zsh" | "shell" | "shellsession" | "console" => "sh",
        "json" | "jsonc" | "json5" => "json",
        "js" | "javascript" => "js",
        "jsx" => "jsx",
        "ts" | "typescript" => "ts",
        "tsx" => "tsx",
        "html" | "heex" | "eex" | "leex" => "html",
        "css" => "css",
        "py" | "python" => "py",
        "md" | "markdown" | "mdown" | "mkd" => "md",
        _ => return None,
    })
}

/// The pieces of `code` in `syntax`, in bytes of it; the rest has the
/// code's own color.
pub(crate) fn read(syntax: &'static str, code: &str) -> Vec<(Range<usize>, Code)> {
    if code.len() > MAX_LENGTH {
        return Vec::new();
    }
    let texts: Vec<&str> = code.split('\n').collect();
    let mut out = Vec::new();
    BLOCKS.with_borrow_mut(|blocks| {
        let old = take(blocks, syntax, &texts);
        let Some(lines) = lines(syntax, &texts, old) else {
            return;
        };
        let mut at = 0;
        for line in &lines {
            out.extend(line.pieces.iter().map(|(r, kind)| (at + r.start..at + r.end, *kind)));
            at += line.text.len() + 1;
        }
        if blocks.len() >= MAX_BLOCKS {
            blocks.remove(0);
        }
        blocks.push(Block { syntax, lines });
    });
    out
}

/// How many lines `a` and `b` start with in common.
fn common<'a>(a: impl Iterator<Item = &'a str>, b: impl Iterator<Item = &'a str>) -> usize {
    a.zip(b).take_while(|(a, b)| a == b).count()
}

/// Takes the lines of the block in `blocks` that `texts` is an edit of: the
/// one it has the most lines in common with.
fn take(blocks: &mut Vec<Block>, syntax: &str, texts: &[&str]) -> Vec<Line> {
    let alike = |block: &Block| {
        let lines = || block.lines.iter().map(|l| l.text.as_str());
        common(lines(), texts.iter().copied()) + common(lines().rev(), texts.iter().copied().rev())
    };
    let best = (0..blocks.len())
        .filter(|&i| blocks[i].syntax == syntax)
        .max_by_key(|&i| alike(&blocks[i]));
    best.map_or_else(Vec::new, |i| blocks.remove(i).lines)
}

/// The lines `texts`, from `old` where they are the same.
fn lines(syntax: &str, texts: &[&str], mut old: Vec<Line>) -> Option<Vec<Line>> {
    let start = CodeScopes::new(syntax)?;
    let most = old.len().min(texts.len());
    let head = common(old.iter().map(|l| l.text.as_str()), texts.iter().copied());
    let tail = common(
        old.iter().rev().map(|l| l.text.as_str()),
        texts.iter().rev().copied(),
    )
    .min(most - head);
    let kept = old.split_off(old.len() - tail);
    let stood = old.last().map_or_else(|| start.clone(), |l| l.after.clone());
    old.truncate(head);
    let mut lines = old;
    let mut at = lines.last().map_or(start, |l| l.after.clone());
    let changed = texts.len() - tail;
    lines.extend(texts[head..changed].iter().map(|text| line(text, &mut at)));
    if at == stood {
        lines.extend(kept);
    } else {
        lines.extend(texts[changed..].iter().map(|text| line(text, &mut at)));
    }
    Some(lines)
}

fn line(text: &str, at: &mut CodeScopes) -> Line {
    let mut pieces: Vec<(Range<usize>, Code)> = Vec::new();
    at.line(&format!("{text}\n"), |range, scopes| {
        let range = range.start..range.end.min(text.len());
        let Some(kind) = text.get(range.clone()).and_then(|piece| kind(piece, scopes)) else {
            return;
        };
        match pieces.last_mut() {
            Some((last, of)) if last.end == range.start && *of == kind => last.end = range.end,
            _ => pieces.push((range, kind)),
        }
    });
    Line { text: text.to_owned(), pieces, after: at.clone() }
}

/// What `piece` is, under `scopes` (the innermost first).
fn kind(piece: &str, scopes: &[String]) -> Option<Code> {
    let piece = piece.trim();
    if piece.is_empty() {
        return None;
    }
    // A key is a property, though a JSON one is a string too.
    if scopes.iter().any(|s| under(s, "meta.mapping.key")) {
        return Some(Code::Variable);
    }
    scopes.iter().find_map(|scope| of_scope(scope, piece))
}

fn under(scope: &str, name: &str) -> bool {
    scope
        .strip_prefix(name)
        .is_some_and(|rest| rest.is_empty() || rest.starts_with('.'))
}

/// What `piece` is by one of its scopes, or `None` to let the scope around
/// it say.
fn of_scope(scope: &str, piece: &str) -> Option<Code> {
    let is = |names: &[&str]| names.iter().any(|name| under(scope, name));
    let word = piece.chars().all(|c| c.is_alphabetic());
    Some(if is(&["punctuation.definition", "string.unquoted"]) {
        // The quotes are the string's.
        return None;
    } else if is(&["punctuation"]) {
        Code::Operator
    } else if is(&["comment", "markup.strikethrough"]) {
        Code::Comment
    } else if is(&["string", "constant.character.escape", "markup.raw"]) {
        Code::String
    } else if is(&["constant.language"]) {
        match piece {
            "null" | "undefined" | "None" => Code::Keyword,
            _ => Code::Number,
        }
    } else if is(&["constant.numeric"]) {
        Code::Number
    } else if is(&["keyword.operator", "storage.type.function.arrow"]) {
        if word { Code::Keyword } else { Code::Operator }
    } else if is(&[
        "keyword",
        "storage",
        "variable.language",
        "entity.name.section",
        "markup.heading",
        "markup.bold",
    ]) {
        Code::Keyword
    } else if is(&[
        "entity.name.function",
        "support.function",
        "support.macro",
        "variable.function",
        "markup.underline.link",
    ]) {
        Code::Function
    } else if is(&[
        "support.type.property-name",
        "entity.other.attribute-name",
        "entity.name.label",
        "variable",
        "meta.object-literal.key",
        "meta.generic-name",
    ]) {
        Code::Variable
    } else if is(&[
        "entity.name",
        "entity.other.inherited-class",
        "support.type",
        "support.class",
        "markup.italic",
        "markup.quote",
    ]) {
        Code::Type
    } else {
        return None;
    })
}

#[cfg(test)]
mod tests {
    use super::*;

    fn pieces(info: &str, code: &str) -> Vec<(String, Code)> {
        read(syntax(info).expect("a known language"), code)
            .into_iter()
            .map(|(range, kind)| (code[range].trim().to_owned(), kind))
            .collect()
    }

    fn has(pieces: &[(String, Code)], text: &str, kind: Code) {
        assert!(pieces.contains(&(text.to_owned(), kind)), "{text}: {pieces:?}");
    }

    #[test]
    fn typescript_is_colored() {
        let found = pieces("ts", "// why\nconst answer = find(42, 'a');");
        has(&found, "// why", Code::Comment);
        has(&found, "const", Code::Keyword);
        has(&found, "answer", Code::Variable);
        has(&found, "=", Code::Operator);
        has(&found, "find", Code::Function);
        has(&found, "42", Code::Number);
        has(&found, "'a'", Code::String);
    }

    #[test]
    fn a_json_key_is_no_string() {
        let found = pieces("jsonc", "{ \"name\": \"nsh\" }");
        has(&found, "\"nsh\"", Code::String);
        assert!(!found.contains(&("\"name\"".to_owned(), Code::String)), "{found:?}");
    }

    #[test]
    fn other_languages_are_left_plain() {
        assert_eq!(syntax("rust"), None);
        assert_eq!(syntax(""), None);
        assert_eq!(syntax("TypeScript"), Some("ts"));
    }

    /// An edit reads the block on from its line; what it gives is what
    /// reading all of it anew gives.
    #[test]
    fn an_edited_block_reads_as_a_new_one() {
        let texts = [
            "let a = 1;\nlet b = 2;\nlet c = 3;",
            "let a = 1;\nlet bc = 'x';\nlet c = 3;",
            // A comment that opens takes the lines after it.
            "let a = 1;\n/* let bc = 'x';\nlet c = 3;",
            "let a = 1;\n/* let bc = 'x'; */\nlet c = 3;",
            "let a = 1;\nlet c = 3;",
            "let c = 3;",
            "let a = 1;\nlet c = 3;\nlet c = 3;",
        ];
        let edited: Vec<_> = texts.iter().map(|text| read("ts", text)).collect();
        for (text, edited) in texts.iter().zip(edited) {
            BLOCKS.with_borrow_mut(Vec::clear);
            assert_eq!(edited, read("ts", text), "{text}");
        }
    }
}
