//! How much of a streaming answer to show: whole blocks only, as
//! `packages/ui` `components/chat/lib/streamTextCommit.ts` decides on every
//! render of a streaming text part. Lengths and limits count UTF-16 units
//! and whitespace is JavaScript's, so the cut lands where React's does
//! (`stream_commit.cases.json`, recorded from the TS module in Bun).

const HOLD_MAX_UNITS: usize = 1500;
const LINE_HOLD_MAX_UNITS: usize = 320;

fn units(text: &str) -> usize {
    text.encode_utf16().count()
}

/// `\s` in a JavaScript regular expression.
fn js_space(c: char) -> bool {
    c == '\u{feff}' || (c != '\u{85}' && c.is_whitespace())
}

/// What `.` in a JavaScript regular expression does not match.
fn line_terminator(c: char) -> bool {
    matches!(c, '\n' | '\r' | '\u{2028}' | '\u{2029}')
}

fn js_trim(text: &str) -> &str {
    text.trim_matches(js_space)
}

/// `\p{Default_Ignorable_Code_Point}` (Unicode 16).
fn default_ignorable(c: char) -> bool {
    matches!(c as u32,
        0x00AD | 0x034F | 0x061C | 0x115F..=0x1160 | 0x17B4..=0x17B5 | 0x180B..=0x180F
        | 0x200B..=0x200F | 0x202A..=0x202E | 0x2060..=0x206F | 0x3164 | 0xFE00..=0xFE0F
        | 0xFEFF | 0xFFA0 | 0xFFF0..=0xFFF8 | 0x1BCA0..=0x1BCA3 | 0x1D173..=0x1D17A
        | 0xE0000..=0xE0FFF)
}

/// `packages/ui` `lib/invisibleText.ts`.
pub fn is_invisible_text(text: &str) -> bool {
    text.chars().all(|c| js_space(c) || default_ignorable(c))
}

/// `/^ {0,3}(`{3,}|~{3,})/`: the fence's run of marks.
fn fence(line: &str) -> Option<&str> {
    let indent = line.len() - line.trim_start_matches(' ').len();
    if indent > 3 {
        return None;
    }
    let rest = &line[indent..];
    let mark = rest.chars().next().filter(|c| *c == '`' || *c == '~')?;
    let run = rest.len() - rest.trim_start_matches(mark).len();
    (run >= 3).then(|| &rest[..run])
}

/// `/^\s*(?:[-*+]|\d+[.)])\s/`.
fn list_item_start(line: &str) -> bool {
    let rest = line.trim_start_matches(js_space);
    let mut chars = rest.chars();
    match chars.next() {
        Some('-' | '*' | '+') => chars.next().is_some_and(js_space),
        Some(c) if c.is_ascii_digit() => {
            let after = rest.trim_start_matches(|c: char| c.is_ascii_digit());
            let mut chars = after.chars();
            matches!(chars.next(), Some('.' | ')')) && chars.next().is_some_and(js_space)
        }
        _ => false,
    }
}

/// `/^ {0,3}#{1,6}\s/`.
fn heading(line: &str) -> bool {
    let indent = line.len() - line.trim_start_matches(' ').len();
    if indent > 3 {
        return false;
    }
    let rest = &line[indent..];
    let hashes = rest.len() - rest.trim_start_matches('#').len();
    (1..=6).contains(&hashes) && rest[hashes..].chars().next().is_some_and(js_space)
}

/// `/^ {0,3}(?:\*\*|__)[^*_].*(?:\*\*|__):?\s*$/`.
fn bold_title(line: &str) -> bool {
    let indent = line.len() - line.trim_start_matches(' ').len();
    if indent > 3 {
        return false;
    }
    let rest = &line[indent..];
    if !(rest.starts_with("**") || rest.starts_with("__")) {
        return false;
    }
    let mut after = rest[2..].chars();
    if !after.next().is_some_and(|c| c != '*' && c != '_') {
        return false;
    }
    let tail = after.as_str();
    let open_end = tail.find(line_terminator).unwrap_or(tail.len());
    let end = tail.trim_end_matches(js_space).len();
    let closes_at = |close_end: usize| {
        close_end >= 2
            && close_end - 2 <= open_end
            && matches!(&tail.as_bytes()[close_end - 2..close_end], b"**" | b"__")
    };
    closes_at(end) || (end >= 1 && tail.as_bytes()[end - 1] == b':' && closes_at(end - 1))
}

fn title_line(line: &str) -> bool {
    heading(line) || bold_title(line)
}

/// Where each finished block ends (a byte offset after its last line) and
/// whether it is a title alone.
fn block_ends(text: &str) -> Vec<(usize, bool)> {
    let mut ends = Vec::new();
    let mut open_fence: Option<(char, usize)> = None;
    let mut lines: Vec<&str> = Vec::new();
    let mut start = 0;
    let close = |ends: &mut Vec<(usize, bool)>, lines: &mut Vec<&str>, end: usize| {
        let mut content = lines.iter().filter(|line| !js_trim(line).is_empty());
        if let Some(first) = content.next() {
            ends.push((end, content.next().is_none() && title_line(first)));
        }
        lines.clear();
    };
    while start < text.len() {
        let Some(newline) = text[start..].find('\n').map(|at| start + at) else { break };
        let line = &text[start..newline];
        let end = newline + 1;
        start = end;
        let marker = fence(line);
        if let Some((mark, length)) = open_fence {
            lines.push(line);
            if let Some(marker) = marker
                && marker.starts_with(mark)
                && marker.len() >= length
                && js_trim(line) == marker
            {
                open_fence = None;
                close(&mut ends, &mut lines, end);
            }
            continue;
        }
        if let Some(marker) = marker {
            open_fence = marker.chars().next().map(|mark| (mark, marker.len()));
            lines.push(line);
            continue;
        }
        if js_trim(line).is_empty() {
            close(&mut ends, &mut lines, end);
            continue;
        }
        lines.push(line);
        let next = &text[end..text[end..].find('\n').map_or(text.len(), |at| end + at)];
        if list_item_start(next) || heading(next) {
            close(&mut ends, &mut lines, end);
        }
    }
    ends
}

/// The end of the last sentence in `held`: `/[.!?…][)"'»”’]?\s/g`'s last
/// match.
fn last_sentence_end(held: &str) -> Option<usize> {
    let mut last = None;
    let mut chars = held.char_indices();
    while let Some((_, c)) = chars.next() {
        if !matches!(c, '.' | '!' | '?' | '…') {
            continue;
        }
        let mut ahead = chars.clone();
        let space = match ahead.next() {
            Some((at, space)) if js_space(space) => Some((at, space)),
            Some((_, ')' | '"' | '\'' | '»' | '”' | '’')) => ahead.next().filter(|(_, space)| js_space(*space)),
            _ => None,
        };
        if let Some((at, space)) = space {
            last = Some(at + space.len_utf8());
            chars = ahead;
        }
    }
    last
}

fn committed_lines(text: &str) -> usize {
    let committed = text.rfind('\n').map_or(0, |at| at + 1);
    let held = &text[committed..];
    if units(held) <= LINE_HOLD_MAX_UNITS {
        return committed;
    }
    if let Some(end) = last_sentence_end(held)
        && end > 0
    {
        return committed + end;
    }
    if let Some(space) = held.rfind(' ')
        && space > 0
    {
        return committed + space + 1;
    }
    text.len()
}

/// The byte length of the part of a streaming `text` to show: React's
/// `commitStreamedText(text).length`, in bytes.
pub fn committed_len(text: &str) -> usize {
    if text.is_empty() {
        return 0;
    }
    let ends = block_ends(text);
    let committed = ends.iter().rev().find(|(_, title)| !title).map_or(0, |(end, _)| *end);
    if units(&text[committed..]) <= HOLD_MAX_UNITS {
        return committed;
    }
    committed_lines(text)
}

/// The part of a streaming `text` to show (`commitStreamedText`).
pub fn commit_streamed_text(text: &str) -> &str {
    &text[..committed_len(text)]
}

/// Whether a streaming `text` shows anything yet (`hasShownStreamedText`).
pub fn has_shown_streamed_text(text: &str) -> bool {
    units(text) > HOLD_MAX_UNITS || !is_invisible_text(commit_streamed_text(text))
}

#[cfg(test)]
mod tests {
    use super::*;
    use serde_json::Value;

    /// Every case `tools/stream-commit/record.ts` recorded from the TS
    /// module in Bun: the text, the prefix in UTF-16 units, what React
    /// commits of it in UTF-16 units, and whether it shows anything.
    #[test]
    fn commits_what_react_commits() {
        let fixture: Value = serde_json::from_str(include_str!("stream_commit.cases.json")).unwrap();
        let texts: Vec<Vec<u16>> = fixture["texts"]
            .as_array()
            .unwrap()
            .iter()
            .map(|text| text.as_str().unwrap().encode_utf16().collect())
            .collect();
        let mut checked = 0;
        for case in fixture["cases"].as_array().unwrap() {
            let case = case.as_array().unwrap();
            let text = &texts[case[0].as_u64().unwrap() as usize];
            let prefix = String::from_utf16(&text[..case[1].as_u64().unwrap() as usize]).unwrap();
            let committed = commit_streamed_text(&prefix);
            assert_eq!(units(committed), case[2].as_u64().unwrap() as usize, "commit of {prefix:?}");
            assert_eq!(has_shown_streamed_text(&prefix), case[3].as_bool().unwrap(), "shown of {prefix:?}");
            checked += 1;
        }
        assert!(checked > 1000, "only {checked} cases");
    }

    #[test]
    fn never_shrinks_as_the_text_grows() {
        let reply = "Intro paragraph.\n\n## Plan\n\n- first\n- second\n\n```ts\nconst x = 1;\n```\n\n**Done**\n\nClosing words.\n\n";
        let mut previous = "";
        for (end, _) in reply.char_indices().chain([(reply.len(), ' ')]) {
            let committed = commit_streamed_text(&reply[..end]);
            assert!(committed.starts_with(previous));
            previous = committed;
        }
        assert_eq!(previous, reply);
    }
}
