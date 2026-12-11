# base: Mark ranges of characters in a diff

A find in a `DiffView` can only select the whole line of a match. With several matches on a line, or a match in a long one, the reader still has to search the line by eye.

This adds `marks`: ranges of characters within lines, each with a class or a color of its own.

```tsx
<DiffView
  oldValue={before}
  newValue={after}
  marks={matches().map((match, i) => ({
    side: match.side, line: match.line, start: match.start, end: match.end,
    class: i === current() ? "bg-amber-500/60" : "bg-amber-500/30",
  }))}
/>
```

- `line` counts from 0 in the diff's text for its side, as an annotation's does. `start` and `end` (exclusive) are UTF-16 units of the line's text without its line break, so a JS string's offsets work as they are. A tab is one unit and the mark covers its spaces. A mark that takes half of a surrogate pair takes all of it.
- A mark past the end of its line is cut there. One with no characters, or on a line that is collapsed or that the texts no longer have, is not drawn. When the app replaces the texts and sends new marks later, the old ones show on the new lines until then.
- Where two marks overlap, the later in the list shows.
- In a unified diff an unchanged line shows the marks of its new side.

## How it draws

The words changed within a line are spans with a background, and marks use the same spans. They cut a line's spans after its tabs are expanded and before it wraps, so the text, its tokens and where it wraps stay the same. A mark over a changed word is a span inside the word's.

For that the core changes too: a nested `Text`'s translucent background now shows the background of the `Text` around it, as CSS paints inline boxes. Before, the inner one replaced the outer. An opaque inner background looks as it did.

A find sends other marks on every key. Each row in view keeps the marks of its own line, and only the rows whose marks changed draw again. Nothing is diffed or highlighted again.

## Tests

Unit tests in `nsh-base` (`diff::marks::tests`) and `nsh-core` (`core::tests::a_span_s_background_paints_over_the_one_around_it`). Upstream, also add a headless case to `crates/nsh-base/tests/base/diff.rs`, which the published crate cannot run, and move the `DiffMark` export in `crates/nsh-base/src/lib.rs` into the list of the diff's types.
