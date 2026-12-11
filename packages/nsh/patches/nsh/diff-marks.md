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
- `color` accepts a CSS background color and defaults to the theme's selection color. A background in `class`, such as `bg-status-warning/30`, takes precedence.

## How it draws

The words changed within a line are spans with a background, and marks use the same spans. They cut a line's spans after its tabs are expanded and before it wraps, so the text, its tokens and where it wraps stay the same. A mark over a changed word is a span inside the word's.

For that the core changes too: a nested `Text`'s translucent background now shows the background of the `Text` around it, as CSS paints inline boxes. Before, the inner one replaced the outer. An opaque inner background looks as it did.

A find sends other marks on every key. Each row in view keeps the runs of its own marks. When the runs are equal, their memo leaves downstream drawing unchanged. Mapping UTF-16 units to expanded byte offsets scans only up to the last requested unit and stores two edges per mark.

## Tests

Unit tests in `nsh-base` (`diff::marks::tests`) cover mark runs and memo invalidation. `nsh-core` tests the nested background in `core::tests::a_span_s_background_paints_over_the_one_around_it`. OpenChamber's `tests/ui/inline-diff.test.tsx` checks the background of a match in a real `DiffView`.
