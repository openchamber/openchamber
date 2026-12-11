# input: Decorations the platforms share, chips that fit, and the pointer over them

Follows `0001-input-decorations.md`. Not upstream yet: open it after that one, or folded into it.

Four things, in `nsh-core`, `nsh-engine` and the macOS host:

1. **Shared rules.** How an edit moves the list, where the caret and edits go around atomic ranges, when a list waits for an input method and where a fill sits were AppKit code. They are `nsh_core::input_decorations` now, on UTF-16 offsets, so each platform adds drawing only. The cases are data (`cases.json`), for the platforms that write the rules again in Java and JavaScript.
2. **Fills where CSS puts them.** A fill without a height of its own covers the font's box on each line, and one with a height is centered on half an `x` above the baseline (`vertical-align: middle`). Before, it was the text segment's frame and its center, which follow the line.
3. **Chips that fit.** `margin`, `maxWidth` (the label ends in an ellipsis, and never wider than the text less `2ch`), `borderStyle: "dashed"` for a chip whose file is missing, and `iconOriginal` for an icon in its own colors.
4. **The pointer.** A decoration with a `key` reports `onDecorationPress` (with the key, the modifiers held and how many presses in a row) and `onDecorationHover`; `cursor: "pointer"` shows the pointing hand. A press still does what it does in the text. There is no tooltip path for a range (the core's hints belong to elements), so the app shows its own over the `pageBounds` of the hover event.

```tsx
<Input
  multiline
  decorations={[{ start: 4, end: 21, key: "retry.ts", cursor: "pointer", label: "retry.ts", maxWidth: 288, margin: 1, ... }]}
  onDecorationPress={(e) => e.clicks === 1 && open(e.key)}
  onDecorationHover={(e) => tooltip.set(e.key === null ? null : { key: e.key, anchor: e.pageBounds })}
/>
```

## How it works

- `DecorState` keeps the list, `DecorPointer` what the pointer is over and went down on, `fill_vertical` and `fit_chip` the geometry. macOS wraps them.
- On macOS a press is AppKit's own mouse tracking: what it went down on is found before `mouseDown:`, what it came up on after. The hover comes from the root view's mouse moves, which it gets over hosted editors too.
- The two event kinds are appended to the protocol (Android's `Native.java` has their codes). `nsh-engine` adds `pageBounds` to them as it does for `onCaretMove`, which is why it is among the patched crates now.

## What to verify

- `cargo test -p nsh-core input_decorations`, and `ops::tests::androids_event_codes_follow_the_kinds` and `js::tests::every_event_is_typed_or_internal` with it.
- On macOS, the composer's suites as before: chips, the caret and Backspace around them, undo, input methods.
- On macOS, by eye: each line of a code block has a fill of its own with the page between them; a click on a chip is reported once, a double click as 1 and 2; dragging a selection that starts on a chip and ends elsewhere reports nothing; the pointing hand over a chip with `cursor: "pointer"`, the text cursor beside it.
- The platforms without decorations build and draw the text as before.
