# NSH 0.9.0 behaviors the composer works around

Each item is ready to file upstream as written. The composer works around these behaviors separately from its
[inline input decorations patch](../../patches/nsh/0001-input-decorations.md).

## 1. macOS: `onChange` does not carry the text being composed

The forms guide (*Input methods*) says that on macOS `onChange` also reports the text being composed. In a
multiline `Input` on 0.9.0 it does not: while marked text is set, only `onCompositionChange` fires, and the value
`onChange` last reported is the committed text. Reproduced with `TextProbe` (`setMarkedText:selectedRange:replacementRange:`
on the focused `NSTextView`, which is what an input method calls): typing `日本語 `, then marking `k`, `か`, …,
`かんじ`, `漢字` and inserting `漢字` gives exactly one `onChange`, `"日本語 漢字"`, after the last mark.

Effect: an app that counts or saves the draft from `onChange` sees no composed text until the commit, as on
Windows and Linux. The composer does not depend on either behavior.

## 2. macOS: the commit's `onChange` can come after `onCompositionChange({ composing: false })`

The guide says the committed text reaches `onChange` before the composition's end. With the input method's own
commit (`insertText:`) and with `commitComposition()` from a button press it does. When a paste ends the
composition (`app.paste` on the focused input while text is marked), the order is: composition end, a selection
change to `{0, 0}`, a selection change to the caret, then the `onChange` of the commit.

Effect: code that acts on the composition's end with the value it has (send the draft, insert at the caret) works
on the old text. The composer queues such actions until the commit's `onChange` arrives, or 50 ms after the end
when the `onChange` came first (`whenNotComposing` in `src/ui/composer/Composer.tsx`).

## 3. Headless: an `Input` keeps no caret

`nsh-testing`'s headless input appends `insertText` at the end and ignores `setSelection`; `keyboard.press` of a
letter reaches no `onKeyDown` when no input has the focus. Anything that replaces a range (a picked completion, a
removed citation, a large paste turned into a file) or redirects typed keys can only be tested with
`--target macos`. A caret and selection model in `crates/nsh-testing/src/headless` (the text, a UTF-16 selection,
`insertText` replacing it, `setSelection` and the arrow keys moving it) would make those tests run in CI.

## 4. Windows: one paragraph direction for the whole field

`text_input.rs` sets `PFM_RTLPARA` for every paragraph from the app's layout direction, so a Hebrew or Arabic line
in an English UI keeps a left-to-right base on Windows, while macOS gives each paragraph its natural direction.
See `windows.md`, risk 4.

## 5. macOS: syntax foreground colors can disappear after the text settles

The composer reports the expected color ranges for a Markdown link, a `~path`, and numbered list markers.
The AppKit capture can show those ranges in the default foreground after the last edit, even after waiting for
the decoration update and the next frame. Chip fills, labels, code backgrounds, and font weights are visible
in the same capture. Verify the macOS `renderingAttributesValidator` lifecycle before treating foreground colors
as visually equivalent to the React composer.
