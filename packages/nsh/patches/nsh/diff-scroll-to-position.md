# base: Scroll a diff to a position

A find in a `DiffView` has to bring its current match into view. The ref scrolls to a change or to an offset, so an app worked out a line's place from `hunkBounds()` and the line height. That is wrong below a wrapped line or an annotation in the same change, and nothing scrolls a side sideways.

This adds `scrollToPosition` to the ref. It needs `diff-marks.patch`, whose column offsets it shares.

```tsx
const top = await ref.scrollToPosition(
  { side: "new", line, column: match.start, endColumn: match.end },
  { align: "center" },
);
```

- The line goes where `align` says (`"start"` by default). Sideways it moves as little as shows the characters, as CSSOM's `nearest`. The scroll is instant.
- `line` is zero-based in the diff text for `side`. `column` starts at 0 by default. `endColumn` is exclusive and defaults to the unit after `column`. Columns are UTF-16 units of the line without its line break, so a JS string's offsets work as they are. A tab is one unit.
- It scrolls the view's own rows and every `Scroll` around the diff, so a diff as tall as its rows comes into view in the app's scroll view too. The split sides go sideways together, as when a user scrolls one. A `List` around the diff is left alone, as `reveal` leaves one.
- A collapsed line opens from the nearer change, with 20 lines past it. A collapsed file opens whole.
- The result is the top of the line among the rows, for an app that scrolls something itself. It is `null` while the line does not show: the gap has just opened, the view has no size yet (it scrolls once it has one), or the texts have no such line. An app calls again while it is `null`.

## How it finds the place

An empty view stands over the characters and `reveal` brings it into view. The core resolves that into scrolls from the layout of the same commit, so no platform changes.

The top comes from the rows' geometry, which counts wrapped lines and annotations. The left edge is measured with the platform's text engine, so emoji and other fallback glyphs are where they are drawn. Counting columns puts a CJK character about a fifth of its width too far right, which over a hundred of them is past the edge of a narrow pane. Lines that wrap never scroll sideways.

## Tests

`cargo test -p nsh-base --lib diff::position` and `diff::files::tests::a_line_s_collapsed_file_is_found_on_its_side`.
