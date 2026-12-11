# File Type Icons Sprite

This directory keeps the source file-type SVG icons and the generated sprite used by the UI.

## Runtime behavior

- The UI resolves an icon id in `packages/ui/src/lib/fileTypeIconName.ts`; `fileTypeIcons.ts` beside it mounts it in the page.
- Valid icon ids are loaded from `packages/ui/src/lib/fileTypeIconIds.ts`.
- `packages/ui/src/components/icons/FileTypeIcon.tsx` renders the icon with `<use href="...#icon-id" />` from `sprite.svg`.
- `sprite.svg` is a bundled asset (`?url`) read as text with `readBundledTextAsset` (`lib/runtime-fetch.ts`, from the page's own origin, past the runtime fetch bridge) once the shell is interactive. A `?raw` import kept it twice, as the module's source text and as the string, 0.92 MB each; read as text it is held once. Only the symbols a page asks for are mounted into the document, each with the symbols its `<use>` elements reference. Mounted whole, its two thousand symbols and the shadow trees of its internal `<use>` elements held about 14 MB of DOM in the desktop window.
- The mounted symbols stay inside an `<svg style="display: none">`, so their internal `<use>` elements are not rendered: iOS WebKit walks the rendered DOM on every text field focus, and the rendered sprite added about 150 ms before the keyboard could start. Paint servers (gradients, clip paths, masks, filters) do not resolve from a hidden subtree, so each mounted symbol's paint servers move into a zero-size rendered `<svg>` next to it.

The sprite generator rewrites internal SVG ids per icon (gradients, clip paths, filters) so ids do not collide after packing all icons into one file.

## Build step

- No special step is required for normal `dev`/`build`.
- Regenerate the sprite only when icon source files in this folder change:

```bash
bun run icons:sprite
```

The command regenerates both `sprite.svg` and `packages/ui/src/lib/fileTypeIconIds.ts`.
Both generated files are committed and consumed automatically by app builds.

If you only run `bun run dev`, `bun run build`, `bun run lint`, or `bun run type-check`, no extra sprite step is needed unless the source icon files changed.
