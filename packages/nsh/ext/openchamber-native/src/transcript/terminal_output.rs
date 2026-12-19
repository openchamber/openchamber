//! What a finished command's output reads as once a terminal has drawn it, as
//! `packages/ui`'s `renderTerminalOutput`: a line written over itself keeps its
//! last text, and colors go.

use std::borrow::Cow;

const MAX_SYNTHETIC_CELLS: usize = 100_000;

struct Screen {
    lines: Vec<Vec<char>>,
    synthetic: usize,
    row: usize,
    column: usize,
}

impl Screen {
    fn move_to_row(&mut self, row: usize) {
        let missing = (row + 1).saturating_sub(self.lines.len());
        let added = missing.min(MAX_SYNTHETIC_CELLS - self.synthetic);
        self.lines.resize(self.lines.len() + added, Vec::new());
        self.synthetic += added;
        self.row = row.min(self.lines.len() - 1);
    }

    fn write(&mut self, character: char) {
        let line = &mut self.lines[self.row];
        let column = self.column.min(line.len() + MAX_SYNTHETIC_CELLS - self.synthetic);
        if column > line.len() {
            self.synthetic += column - line.len();
            line.resize(column, ' ');
        }
        if column == line.len() {
            line.push(character);
        } else {
            line[column] = character;
        }
        self.column = column + 1;
    }

    fn control(&mut self, command: char, parameters: &[usize]) {
        let first = parameters.first().copied().unwrap_or(0);
        let count = first.max(1);
        match command {
            'A' => self.row = self.row.saturating_sub(count),
            'B' => self.move_to_row(self.row.saturating_add(count)),
            'C' => self.column = self.column.saturating_add(count),
            'D' => self.column = self.column.saturating_sub(count),
            'G' => self.column = count - 1,
            'H' | 'f' => {
                self.move_to_row(count - 1);
                self.column = parameters.get(1).copied().unwrap_or(0).max(1) - 1;
            }
            'K' => {
                let line = &mut self.lines[self.row];
                match first {
                    1 => line.iter_mut().take(self.column.saturating_add(1)).for_each(|cell| *cell = ' '),
                    2 => line.clear(),
                    _ => line.truncate(self.column),
                }
            }
            _ => {}
        }
    }
}

/// `Number.parseInt(value, 10) || 0`.
fn number(parameter: &str) -> usize {
    let digits = parameter.trim_start();
    let end = digits.find(|c: char| !c.is_ascii_digit()).unwrap_or(digits.len());
    if end == 0 { 0 } else { digits[..end].parse().unwrap_or(usize::MAX / 4) }
}

pub fn render(output: &str) -> Cow<'_, str> {
    if !output.contains(['\u{1b}', '\r', '\u{8}']) {
        return Cow::Borrowed(output);
    }
    let mut screen = Screen { lines: vec![Vec::new()], synthetic: 0, row: 0, column: 0 };
    let mut rest = output;
    while let Some(character) = rest.chars().next() {
        rest = &rest[character.len_utf8()..];
        match character {
            '\n' => {
                screen.row += 1;
                screen.column = 0;
                if screen.row == screen.lines.len() {
                    screen.lines.push(Vec::new());
                }
            }
            '\r' => screen.column = 0,
            '\u{8}' => screen.column = screen.column.saturating_sub(1),
            '\u{1b}' => match rest.chars().next() {
                Some('[') => {
                    let Some(end) = rest[1..].find(|c: char| ('@'..='~').contains(&c)) else { break };
                    let parameters: Vec<usize> = rest[1..=end].split(';').map(number).collect();
                    let command = char::from(rest.as_bytes()[end + 1]);
                    screen.control(command, &parameters);
                    rest = &rest[end + 2..];
                }
                Some(']') => {
                    let bytes = rest.as_bytes();
                    let end = bytes.iter().enumerate().find_map(|(at, byte)| match byte {
                        0x07 => Some(at + 1),
                        0x1b if bytes.get(at + 1) == Some(&b'\\') => Some(at + 2),
                        _ => None,
                    });
                    let Some(end) = end else { break };
                    rest = &rest[end..];
                }
                Some(next) => rest = &rest[next.len_utf8()..],
                None => break,
            },
            _ => screen.write(character),
        }
    }
    let lines: Vec<String> = screen.lines.into_iter().map(|line| line.into_iter().collect()).collect();
    Cow::Owned(lines.join("\n"))
}

#[cfg(test)]
mod tests {
    use super::render;

    #[test]
    fn plain_text_stays() {
        assert_eq!(render("one\ntwo\n"), "one\ntwo\n");
        assert_eq!(render("one\r\ntwo\r\n"), "one\ntwo\n");
    }

    #[test]
    fn a_line_written_over_keeps_its_last_text() {
        assert_eq!(render("Build\n 10%\r 50%\r100%\nDone\n"), "Build\n100%\nDone\n");
        assert_eq!(render("long line\rshort"), "shortline");
        assert_eq!(render("ab\u{8}c"), "ac");
    }

    #[test]
    fn cursor_moves_and_erasures_apply_and_colors_go() {
        assert_eq!(render("aaa\nbbb\n\u{1b}[2A\u{1b}[2Kccc\n\u{1b}[32mgreen\u{1b}[0m end\n"), "ccc\ngreen end\n");
        assert_eq!(render("abcdef\r\u{1b}[2C\u{1b}[K"), "ab");
        assert_eq!(render("\u{1b}[2;3Hx"), "\n  x");
        assert_eq!(render("\u{1b}]0;title\u{7}text\u{1b}]8;;u\u{1b}\\link"), "textlink");
        assert_eq!(render("text\u{1b}[3"), "text");
    }

    #[test]
    fn far_cursor_moves_are_bounded() {
        assert!(render("\u{1b}[999999999B\u{1b}[999999999Cx").len() < 250_000);
    }
}
