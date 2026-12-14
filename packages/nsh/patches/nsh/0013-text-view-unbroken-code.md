# base: Short inline code that keeps to one line

A browser draws a short inline code chip as an inline block: when it doesn't fit at the end of a line, it moves to the next line whole. A `TextView` lays inline code out as a span of its paragraph, so `src/api/retry.ts` breaks after `src/api/` and the rest of the paragraph wraps elsewhere.

- `unbrokenCode` (0 by default, off): inline code of at most this many UTF-16 units gets a word joiner (U+2060) wherever a line could break inside it. Each joiner is in a span that is laid out but not shown, so copies and screen readers leave it out. Lines break around the code, not inside it. Longer code still breaks where its text allows.
