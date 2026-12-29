# Walkthrough client

## Ownership

This module owns the walkthrough wire contract, HTTP reads and mutations, and pure presentation model. The server owns generation, hunk identity and the current diff; the panel owns rendering and navigation.

## Invariants

- Hunk IDs are opaque and resolve only against the server's current index. Missing anchors mark changed code, and uncovered current hunks remain in the tail; clients never invent replacement identity.
- `fileKey` preserves Git's spelling for grouping. Optional `legacyPath` is a
  server-confirmed mapping for existing records and routine notes. The client
  never reconstructs it from a decoded filename or uses `fileKey` as a substitute.
- A failed authoritative read preserves the existing walkthrough. Non-JSON 2xx or 404 responses identify an unsupported route, while non-JSON 5xx responses retain their own failure. A revision ignored by an older server cannot satisfy a revision-specific read.
- Leaving the panel does not cancel paid generation. Explicit cancellation owns that action, and progress polling reads server memory instead of rerunning the full Git pipeline.
- Consecutive hunks of one file share a diff block and one file header so the reader sees continuous code. Phase labels describe only work with meaningful wait time; observations remain facts accepted with the change, separate from findings.
- Both exports escape model text. Markdown separates Story and Code when
  both are present, keeps the Mermaid diagram as a fenced block, flattens
  text blocks to one line, escapes markup, emphasis and code markers, writes URLs
  and emails as code spans so no viewer autolinks them, and uses diff fences
  longer than any backtick run in the patch. A file header covers only
  consecutive hunks of one scope and patch header, so a staged and a working
  edit of one file stay separate diffs. Markdown keeps the original patch.
  HTML omits Git headers and newline markers and strips one diff prefix per
  source line, so an added `++count;` keeps both plus signs. Each hunk resets
  the old and new line counters. A completely empty line inside a hunk is a
  context line, because `diff.suppressBlankEmpty` drops its space; empty lines
  past the hunk's length are ignored. Blank rows hold a `<br>`, since browsers
  leave empty blocks out of a copied selection. CSS displays both numbers outside the
  selectable source text. The standalone HTML escapes
  text, has no scripts or external resources and sets a `default-src 'none'`
  policy. Its contents and Story citations link to generated local IDs.
  Patches use native details elements. The diagram uses the same sanitized
  SVG as chat, falling back to a list of edges if rendering fails.
  HTML embeds the default OpenChamber light and dark palettes and precomputes
  syntax colours for each side of each hunk separately, so a deleted delimiter
  cannot recolour the new code. Its row tints use the same mixes as
  `pierreDiffTint.ts`. Unknown languages,
  oversized lines and lexer failures keep escaped plain text and row colours.

## Decisions

### Why export uses the view model and not the DOM

`export.ts` uses `buildWalkthroughView` to get the same stale stops and uncovered
hunks as the panel. The stream mounts only visible diffs and keeps the uncovered
tail collapsed, so the DOM does not contain the whole walkthrough.

### Why URLs become code spans and not escaped text

GFM viewers find literal autolinks in text after backslash escapes are decoded,
so `https\://` still turns into a link. A code span is never autolinked, keeps
the address intact for copying and needs no invisible characters.
