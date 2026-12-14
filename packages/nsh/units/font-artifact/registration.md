## packages/nsh/harness/Harness.tsx

```tsx
import { FontArtifactFixture } from "./fixtures/font-artifact";
  ["font-artifact", FontArtifactFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { FontArtifactFixture } from "./font-artifact";
  ["font-artifact", FontArtifactFixture],
```

## packages/nsh/ui-units.json

```json
    "components/views/files/previews/FontArtifact.tsx": {
      "module": "src/ui/font-artifact.tsx",
      "exports": {
        "FontArtifact": "FontArtifact"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Font artifact | `views/files/previews/FontArtifact.tsx` | `src/ui/font-artifact.tsx`: native font registration, loading and failure panels, scrollable specimen and glyph rows | NSH registers the font under its embedded family for the lifetime of the app. It has no preview-local alias or unregister call. |
```

## Lifted props

- `fontFace` supplies the result of the browser `FontFace` and `document.fonts` work in `packages/ui/src/components/views/files/previews/FontArtifact.tsx`. Pass a registered `{ family }`, `"loading"`, or `null` for failure. With no override, the component registers `src` with NSH and renders the result.

## Needs from other units

- `file-type-icon` supplies the decorative 40 px file icon for a failed preview. The import uses `FileTypeIcon` with `filePath` and `className`, as in React.
- `content-state` uses a named polite live region for loading. NSH has no `status` role.
- `scrollable-overlay` owns native scrolling. Its public API has no keyboard-focus prop; Chromium makes an overflowing, otherwise non-interactive scroller a tab stop.

## Fixture

Both fixtures load the same unmodified Liberation Sans Regular font from PDF.js, with its license alongside it. The failure fixture feeds malformed font data to the real loaders. The pending browser fixture holds the `FontFace.load()` promise at the browser API, so React's own 200 ms timer and rendering still run. The visible spinner keeps the reference stand's settling probe busy until its timeout; the stand still records the layout. The manual-clock behavior test checks the empty interval and then follows the wait step to the visible loading label. The unit has no action buttons.
