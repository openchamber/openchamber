use std::sync::{Mutex, MutexGuard};

use super::*;

/// The tests that count growing blocks share the process's highlighter.
fn serial() -> MutexGuard<'static, ()> {
    static SERIAL: Mutex<()> = Mutex::new(());
    SERIAL.lock().unwrap_or_else(|poisoned| poisoned.into_inner())
}

/// The token type of the span that holds `word`'s first occurrence.
fn kind_of(code: &str, tokens: &[(Range<usize>, u8)], word: &str) -> &'static str {
    let start = code.find(word).expect("word in code");
    tokens
        .iter()
        .find(|(range, _)| range.start <= start && start + word.len() <= range.end)
        .map_or("(none)", |(_, kind)| TOKEN_TYPES[*kind as usize])
}

fn tokens(language: &str, code: &str) -> Tokens {
    highlight(language_id(language), code, Runs::Records).expect("highlighted natively")
}

/// Spans in order, on character boundaries, inside the code, never over a
/// line break.
fn check_shape(code: &str, tokens: &[(Range<usize>, u8)]) {
    let mut at = 0;
    for (range, _) in tokens {
        assert!(range.start >= at && range.start < range.end && range.end <= code.len(), "{range:?}");
        assert!(code.is_char_boundary(range.start) && code.is_char_boundary(range.end));
        assert!(!code[range.clone()].contains('\n'));
        at = range.end;
    }
}

#[test]
fn languages_get_reacts_tokens() {
    // What @pierre/highlights 0.5.0's codeToTokens types these spans as.
    let ts = "export async function load(id: number): Promise<string> {\n  const s = \"héllo\"; // 注释 😀\n  return s;\n}\n";
    let found = tokens("typescript", ts);
    check_shape(ts, &found);
    assert_eq!(kind_of(ts, &found, "export"), "keyword.import");
    assert_eq!(kind_of(ts, &found, "function"), "keyword.declaration");
    assert_eq!(kind_of(ts, &found, "load"), "function");
    assert_eq!(kind_of(ts, &found, "id"), "variable.parameter");
    assert_eq!(kind_of(ts, &found, "number"), "type.builtin");
    assert_eq!(kind_of(ts, &found, "Promise"), "type");
    assert_eq!(kind_of(ts, &found, "\"héllo\""), "string");
    assert_eq!(kind_of(ts, &found, "// 注释 😀"), "comment");
    assert_eq!(kind_of(ts, &found, "return"), "keyword.control");
    assert_eq!(tokens("ts", ts), found, "an alias");
    assert_eq!(tokens("TypeScript", ts).len(), found.len(), "any case");

    let rs = "fn main() {\n    let x: u32 = 42; // ünïcode\n}\n";
    let found = tokens("rust", rs);
    check_shape(rs, &found);
    assert_eq!(kind_of(rs, &found, "fn"), "keyword.declaration");
    assert_eq!(kind_of(rs, &found, "main"), "function.definition");
    assert_eq!(kind_of(rs, &found, "u32"), "type.builtin");
    assert_eq!(kind_of(rs, &found, "42"), "number");
    assert_eq!(kind_of(rs, &found, "// ünïcode"), "comment");

    let py = "def f(x):\n    \"\"\"doc\"\"\"\n    return x + 1\n";
    let found = tokens("python", py);
    assert_eq!(kind_of(py, &found, "def"), "keyword.declaration");
    assert_eq!(kind_of(py, &found, "\"\"\"doc\"\"\""), "string");
}

#[test]
fn an_editor_learns_which_brackets_are_text() {
    use nsh_base::{CodeSyntax, CodeText};
    let code = "split(\"(\"); // :)\n";
    let tokens = tokens("ts", code);
    let text_at = |at: usize| {
        let (_, kind) = tokens.iter().find(|(range, _)| range.contains(&at)).expect("a token");
        Syntax.text(*kind)
    };
    assert_eq!(text_at(5), None);
    assert_eq!(text_at(7), Some(CodeText::String));
    assert_eq!(text_at(9), None);
    assert_eq!(text_at(15), Some(CodeText::Comment));
}

#[test]
fn unknown_languages_are_plain_text() {
    assert_eq!(language_id("no-such-language"), language_id("text"));
    assert_eq!(language_id("ansi"), language_id("text"));
    assert_eq!(language_id(&fence_language("")), language_id("text"));
    let code = "let x = 1\nlet y = 2";
    let found = tokens("no-such-language", code);
    assert!(found.iter().all(|(_, kind)| TOKEN_TYPES[*kind as usize] == "none"));
    assert_eq!(found.iter().map(|(range, _)| range.len()).sum::<usize>(), code.len() - 1);
}

#[test]
fn relatives_and_fences_resolve_as_the_chat_does() {
    assert_eq!(language_id("vyper"), language_id("python"), "a relative");
    assert_eq!(language_id("v"), language_id("go"));
    assert_eq!(fence_language("TS title=\"a.ts\""), "ts");
    assert_eq!(fence_language("rust,ignore"), "rust,ignore");
    assert_eq!(language_id(&fence_language("rust,ignore")), language_id("text"), "React takes the whole word");
}

#[test]
fn diff_files_resolve_as_pierre_diffs_does() {
    assert_eq!(named_language("src/api/retry.ts"), language_id("typescript"));
    assert_eq!(named_language("packages/a/b.test.tsx"), language_id("tsx"));
    assert_eq!(named_language("docker/Dockerfile"), language_id("dockerfile"));
    assert_eq!(named_language("install.sh"), language_id("bash"), "sh is zsh, the same lexer");
    assert_eq!(named_language("chip.v"), lang_id("verilog").expect("verilog"), "a file, unlike a fence");
    assert_eq!(named_language("a.blade.php"), language_id("html"), "a compound custom extension");
    assert_eq!(named_language(".editorconfig"), language_id("toml"), "a custom file name");
    assert_eq!(named_language("README"), language_id("text"));
    assert_eq!(named_language("rust"), language_id("rust"), "a language's name");
}

/// The whole text lexed fresh, as React's `codeToTokens` lexes it.
fn fresh(lang: u8, code: &str) -> Vec<(Range<usize>, u8)> {
    engine::Instance::new().expect("instance").highlight(lang, code).expect("lexed")
}

/// A growing block, as an answer streams it: one instance lexes it on as it
/// grows, and once its view stops streaming it is lexed whole.
#[test]
fn a_growing_block_resumes_then_ends_on_the_whole_highlight() {
    let code = "const s = `a ${b\n} c`;\n/* x\n y */ let z = \"é😀ü\";\r\nfunction f(a: number) {\n  return a * 2 // done\n}\n";
    let _serial = serial();
    let lang = language_id("typescript");
    service::forget();
    release_streams();
    let mut cuts: Vec<usize> = (1..code.len()).filter(|&i| code.is_char_boundary(i)).step_by(3).collect();
    cuts.push(code.len());
    for (step, &cut) in cuts.iter().enumerate() {
        highlight_streamed(lang, &code[..cut]).expect("native");
        if step > 0 {
            assert_eq!(service::streams(), 1, "one instance for the block at byte {cut}");
        }
    }
    assert_eq!(&highlight(lang, code, Runs::Chat).expect("native")[..], &whole_chat(lang, code)[..]);
    release_streams();
    assert_eq!(service::streams(), 0);
    // A change other than an append starts over, and is still right.
    let edited = code.replacen("const", "let", 1);
    assert_eq!(&highlight(lang, &edited, Runs::Records).expect("native")[..], &fresh(lang, &edited)[..]);
}

/// The whole text's chat runs, as React's chat draws a finished block.
fn whole_chat(lang: u8, code: &str) -> Vec<(Range<usize>, u8)> {
    Runs::Chat.apply(code, &fresh(lang, code))
}

const START: &str = "const a = foo\n";
const GROWN: &str = "const a = foo\n(1)";

/// Streams `START` and then `GROWN` as one block of a streaming view; its
/// tokens while it streams.
fn stream_the_block(lang: u8) -> Tokens {
    service::forget();
    release_streams();
    highlight_streamed(lang, START).expect("native");
    let streamed = highlight_streamed(lang, GROWN).expect("native");
    assert_eq!(service::streams(), 1, "it grew on a live document");
    streamed
}

/// A finished block's `foo` is the function React's whole-text lexing makes
/// it, with the whole text's runs.
fn assert_whole(lang: u8, code: &str, shown: &Tokens) {
    assert_eq!(&shown[..], &whole_chat(lang, code)[..], "{code:?}");
    if code == GROWN {
        assert_eq!(kind_of(code, shown, "foo"), "function");
    }
}

/// The live lexer reads no further than a line: streamed as `const a =
/// foo` and then `(1)` on the next line, `foo` stays a variable while the
/// block streams, where React's whole-text lexing makes it a function. The
/// same block in a view that no longer streams takes the whole text's
/// tokens, color and bold included.
#[test]
fn a_finished_block_drops_what_the_live_lexer_missed() {
    let _serial = serial();
    let lang = language_id("typescript");
    let streamed = stream_the_block(lang);
    assert_eq!(kind_of(GROWN, &streamed, "foo"), "variable", "what the live lexer gives while it streams");
    assert_whole(lang, GROWN, &highlight(lang, GROWN, Runs::Chat).expect("native"));
    assert!(tables::LOOKS[TOKEN_TYPES.iter().position(|t| *t == "function").expect("function")].bold);
}

/// A finished answer with two blocks, `const a = foo` and `const a =
/// foo\n(1)`, the shorter shown first: the longer is not a block that grew.
#[test]
fn a_finished_answer_with_a_block_that_starts_another_is_lexed_whole() {
    let _serial = serial();
    let lang = language_id("typescript");
    stream_the_block(lang);
    release_streams();
    let first = highlight(lang, START, Runs::Chat).expect("native");
    let second = highlight(lang, GROWN, Runs::Chat).expect("native");
    assert_eq!(service::streams(), 0, "nothing is lexed on outside a streaming view");
    assert_whole(lang, START, &first);
    assert_whole(lang, GROWN, &second);
}

/// However a finished answer's blocks are shown again, each is the whole
/// text's: longer first, shorter first, either twice, never streamed.
#[test]
fn a_finished_answer_shows_whole_blocks_in_any_order() {
    let _serial = serial();
    let lang = language_id("typescript");
    for order in [[GROWN, START, GROWN], [START, GROWN, START], [GROWN, GROWN, START], [START, START, GROWN]] {
        stream_the_block(lang);
        release_streams();
        for code in order {
            assert_whole(lang, code, &highlight(lang, code, Runs::Chat).expect("native"));
        }
        assert_eq!(service::streams(), 0, "{order:?}");
    }
    service::forget();
    highlight(lang, START, Runs::Chat).expect("native");
    assert_whole(lang, GROWN, &highlight(lang, GROWN, Runs::Chat).expect("native"));
}

/// A part keeps streaming its own block while a finished answer shows
/// `const a = foo` and `const a = foo\n(1)`: the finished answer's blocks
/// are whole, and the live part keeps lexing on.
#[test]
fn a_finished_answer_beside_a_live_part_is_lexed_whole() {
    let _serial = serial();
    let lang = language_id("typescript");
    service::forget();
    release_streams();
    let other = "let other = 1\n";
    highlight_streamed(lang, other).expect("native");
    highlight_streamed(lang, &format!("{other}let more = 2\n")).expect("native");
    assert_eq!(service::streams(), 1, "the live part lexes on");
    for code in [START, GROWN] {
        assert_whole(lang, code, &highlight(lang, code, Runs::Chat).expect("native"));
    }
    assert_eq!(service::streams(), 1, "the finished answer started no stream");
    highlight_streamed(lang, &format!("{other}let more = 2\nlet most = 3\n")).expect("native");
    assert_eq!(service::streams(), 1, "the live part still lexes on its own stream");
}

/// Two parts stream; one finishes and the other goes on. The finished
/// block, shown by its view that no longer streams, is whole even though
/// its live result and the other part's stream are still there.
#[test]
fn two_streams_where_one_finishes() {
    let _serial = serial();
    let lang = language_id("typescript");
    let streamed = stream_the_block(lang);
    assert_eq!(kind_of(GROWN, &streamed, "foo"), "variable");
    let other = "let other = 1\n";
    highlight_streamed(lang, other).expect("native");
    highlight_streamed(lang, &format!("{other}let more = 2\n")).expect("native");
    assert_eq!(service::streams(), 2);
    // The first part finished: its view shows the block without streaming,
    // before or without any release.
    assert_whole(lang, GROWN, &highlight(lang, GROWN, Runs::Chat).expect("native"));
    assert_whole(lang, START, &highlight(lang, START, Runs::Chat).expect("native"));
    highlight_streamed(lang, &format!("{other}let more = 2\nlet most = 3\n")).expect("native");
    assert_eq!(service::streams(), 2, "the other part lexes on");
    // Its part goes away: every live instance is freed, and the finished
    // block is still whole.
    release_streams();
    assert_eq!(service::streams(), 0);
    assert_whole(lang, GROWN, &highlight(lang, GROWN, Runs::Chat).expect("native"));
}

/// Each line's runs as text.
fn runs_of(language: &str, code: &str, runs: Runs) -> Vec<Vec<String>> {
    let found = highlight(language_id(language), code, runs).expect("native");
    let mut lines = vec![Vec::new()];
    let mut end = 0;
    for (range, _) in found.iter() {
        if code[end..range.start].contains('\n') {
            lines.push(Vec::new());
        }
        lines.last_mut().expect("a line").push(code[range.clone()].to_owned());
        end = range.end;
    }
    lines
}

fn lines(rows: &[&[&str]]) -> Vec<Vec<String>> {
    rows.iter().map(|row| row.iter().map(|s| s.to_string()).collect()).collect()
}

/// The runs React's renderers draw for the same records, as
/// `MarkdownCodeHighlighter`, @pierre/diffs' `renderTokenLines` and
/// `codeToHtml` give them.
#[test]
fn runs_follow_each_react_renderer() {
    let _serial = serial();
    let bash = "if [ -n \"$HOME\" ]; then\n  echo \"ready\" # greet\nfi";
    let ts = "function f() {\n  return g()\n}";
    assert_eq!(
        runs_of("bash", bash, Runs::Chat),
        lines(&[&["if ", "[ ", "-n ", "\"", "$HOME", "\" ", "]", "; ", "then"], &["  ", "echo ", "\"ready\" ", "# greet"], &["fi"]]),
        "a blank run before a bold one stays apart in the chat"
    );
    assert_eq!(
        runs_of("bash", bash, Runs::Diff),
        lines(&[&["if ", "[ ", "-n ", "\"", "$HOME", "\" ", "]", "; ", "then"], &["  echo ", "\"ready\" ", "# greet"], &["fi"]]),
    );
    let ts_runs = lines(&[&["function ", "f", "() {"], &["  return ", "g", "()"], &["}"]]);
    assert_eq!(runs_of("typescript", ts, Runs::Chat), ts_runs);
    assert_eq!(runs_of("typescript", ts, Runs::Diff), ts_runs);
    let html = highlight(language_id("bash"), bash, Runs::Html).expect("native");
    let texts: Vec<&str> = html.iter().map(|(range, _)| &bash[range.clone()]).collect();
    assert_eq!(texts, ["if ", "[ ", "-n ", "\"", "$HOME", "\" ", "]", "; ", "then\n  ", "echo ", "\"ready\" ", "# greet\n", "fi"]);
}

#[test]
fn the_same_code_gets_the_same_tokens() {
    let _serial = serial();
    let code = "fn same() {}\n";
    let a = tokens("rust", code);
    let b = tokens("rust", code);
    assert!(Arc::ptr_eq(&a, &b));
}

#[test]
fn ended_streams_free_their_instances() {
    let _serial = serial();
    let lang = language_id("rust");
    release_streams();
    for block in 0..6 {
        let code = format!("fn block_{block}() {{\n    let x = {block};\n");
        highlight_streamed(lang, &code[..code.len() - 4]);
        highlight_streamed(lang, &code);
    }
    assert!(service::streams() <= 4, "at most four growing blocks keep an instance");
    release_streams();
    assert_eq!(service::streams(), 0);
}

/// Memory the module cannot get (a browser refusing it) leaves the code
/// plain, and the next highlight works on a new instance.
#[test]
fn a_refused_memory_leaves_the_code_plain() {
    let _serial = serial();
    let lang = language_id("typescript");
    let big = "const x = 1;\n".repeat(20_000);
    engine::REFUSE_GROWTH.store(true, std::sync::atomic::Ordering::Relaxed);
    let refused = highlight(lang, &big, Runs::Records).expect("native");
    engine::REFUSE_GROWTH.store(false, std::sync::atomic::Ordering::Relaxed);
    assert!(refused.iter().all(|(_, kind)| *kind == 0), "plain");
    assert_eq!(refused.len(), 20_000, "one plain run a line");
    let small = "const y = 2;\n";
    assert_eq!(&highlight(lang, small, Runs::Records).expect("native")[..], &fresh(lang, small)[..]);
    service::forget();
    assert_eq!(&highlight(lang, &big, Runs::Records).expect("native")[..], &fresh(lang, &big)[..]);
}

#[test]
fn every_token_type_has_a_look() {
    assert_eq!(tables::LOOKS.len(), TOKEN_TYPES.len());
    let named = |name: &str| &tables::LOOKS[TOKEN_TYPES.iter().position(|t| *t == name).expect(name)];
    assert_eq!(named("keyword").color, "syntax-keyword");
    assert_eq!(named("keyword.control").color, "syntax-keyword-control");
    assert!(named("function").bold);
    assert!(named("emphasis").italic);
    assert_eq!(named("none").color, "syntax-foreground");
}

/// Byte spans as `[start, end, type]` in UTF-16 offsets of `code`.
fn utf16(code: &str, spans: &[(Range<usize>, u8)]) -> Vec<(usize, usize, &'static str)> {
    let mut units = vec![0; code.len() + 1];
    let mut unit = 0;
    for (at, c) in code.char_indices() {
        units[at] = unit;
        unit += c.len_utf16();
    }
    units[code.len()] = unit;
    spans.iter().map(|(range, kind)| (units[range.start], units[range.end], TOKEN_TYPES[*kind as usize])).collect()
}

/// The native side of the agreement with React (`tools/highlight`):
/// `HIGHLIGHT_COMPARE=<dir> cargo test --release --lib dump_for_compare -- --ignored`
/// reads `<dir>/inputs.json` and writes `<dir>/native.json`, each input's
/// spans highlighted whole, streamed (grown in pieces through the service
/// as an answer streams a block, then shown once the answer ended) and
/// `live` (the live document's records at the last step, before it ended).
#[test]
#[ignore]
fn dump_for_compare() {
    #[derive(serde::Deserialize)]
    struct Input {
        name: String,
        kind: String,
        lang: String,
        code: String,
    }
    let dir = std::path::PathBuf::from(std::env::var("HIGHLIGHT_COMPARE").expect("HIGHLIGHT_COMPARE names the directory"));
    let inputs: Vec<Input> =
        serde_json::from_str(&std::fs::read_to_string(dir.join("inputs.json")).expect("inputs.json")).expect("inputs");
    let _serial = serial();
    let mut out = Vec::new();
    for input in &inputs {
        let lang = match input.kind.as_str() {
            "fence" => language_id(&fence_language(&input.lang)),
            _ => language_id(&input.lang),
        };
        let whole = fresh(lang, &input.code);
        release_streams();
        let code = &input.code;
        let step = if code.len() > 20_000 { 997 } else { 31 };
        let mut at = 0;
        let mut streamed = None;
        while at < code.len() {
            let mut next = (at + step).min(code.len());
            while !code.is_char_boundary(next) {
                next += 1;
            }
            streamed = highlight_streamed(lang, &code[..next]);
            at = next;
        }
        streamed.expect("native");
        let live = service::stream_records().unwrap_or_else(|| whole.clone());
        release_streams();
        let finished = highlight(lang, code, Runs::Chat).expect("native");
        assert_eq!(&finished[..], &Runs::Chat.apply(code, &whole)[..], "{}: the finished block is the whole text's", input.name);
        let streamed = highlight(lang, code, Runs::Records).expect("native");
        out.push(serde_json::json!({
            "name": input.name,
            "whole": utf16(code, &whole),
            "streamed": utf16(code, &streamed),
            "live": utf16(code, &live),
        }));
    }
    std::fs::write(dir.join("native.json"), serde_json::to_string(&out).expect("json")).expect("native.json");
}
