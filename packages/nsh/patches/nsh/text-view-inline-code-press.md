# base: Let apps make chosen code in a TextView's text pressable

A chat reply names files in inline code (`` `src/app.ts` ``), and the app wants the ones that are real files to read and open as links, as a web app marks a confirmed path in its rendered Markdown. `TextView` draws code in text as a plain span: the app can't tell which code the document holds, can't style one span apart, and nothing reports a press on it.

This adds:

- `pressableCodes` (Rust `pressable_codes`): the code strings the app made pressable. A span of code whose text is one of them, outside links, reads as a link to screen readers, shows the pointing hand, is drawn as the new `codeLink` part (monospace, in the theme's link color, underlined, on no background; the app styles it with `classes.codeLink` / `styles.codeLink` in place of `code`), and reports its presses. Other code is drawn and behaves as before; code inside a link stays the link's (its press, role and hint).
- `onCodePress({ code, modifiers })` (`TextViewEvent::CodePress`), with the modifier keys as `onLinkPress` reports them.
- `ref.inlineCodes()` (`TextViewApi::inline_codes`): the document's code in text, each once, in reading order, without code in links or code blocks. It reads the document the view parsed, so the app checks exactly the code the view shows (Markdown, HTML or the app's document, extensions included) instead of parsing the Markdown again.

The list is read where code in text is made, so a change of it makes again only the rows that hold code. The app sets it once its checks settle, not per check.

Before submitting, verify:

- Code listed in `pressableCodes` shows as a link and a press on it reports `{ code, modifiers }` once; the same code inside a link reports only the link; code not listed takes no presses and keeps the `code` part's look.
- `inlineCodes()` lists the code of paragraphs, headings, lists, quotes, tables, `<details>` summaries and footnotes, and leaves out code blocks and code in links, for Markdown and HTML documents.
- Changing `pressableCodes` makes again only the rows with code (a long document's other rows stay).
- The pointing hand shows over the span on macOS, Windows, Linux and the web. A span may not take a cursor of its own on every backend; if links get theirs from the press alone, the `cursor_pointer()` line can go.
- VoiceOver and TalkBack announce the code as a link and activate it.
