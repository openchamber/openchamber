# ThemeBackdrop registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ThemeBackdropFixture } from "./fixtures/theme-backdrop";
  ["theme-backdrop", ThemeBackdropFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ThemeBackdropFixture } from "./theme-backdrop";
  ["theme-backdrop", ThemeBackdropFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/ThemeBackdrop.tsx": {
      "module": "src/ui/theme-backdrop.tsx",
      "exports": {
        "ThemeBackdrop": "ThemeBackdrop"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Theme backdrop | `layout/ThemeBackdrop.tsx` | `src/ui/theme-backdrop.tsx`: a window-wide decorative layer with picture, tint and pattern, pinned to the workspace's inline end | `data-theme-part` and the browser's adopted stylesheet have no native counterpart. The caller supplies the resolved theme background and an image asset; with no background the layer is transparent. |
```

## Lifted props

- `background` supplies the active background layers that `@/lib/theme/themeLook` sets through CSS. The caller resolves daypart, agent, and activity overrides per layer and supplies the image URL and intrinsic size that `@/lib/theme/themeBackground` and the browser provide in React. Without the prop, the backdrop is transparent, as in the built-in themes.

## Needs from other units

None.

No direct React test mounts `ThemeBackdrop`. The `themeLook.test.ts` pattern and
image cases exercise stylesheet assembly; the paired fixture uses that real
stylesheet on the real backdrop. It covers an image, fit and physical
alignment, tint rounded to zero, and both pattern types. Native layout
assertions require a corresponding React node for every state. The
`theme-backdrop-pointer` fixture places a control under the painted layer;
the native behavior test verifies one activation and that the decoration has
no accessibility node. The native test's layout tree does not sample canvas
pixels; image/tint/pattern color and positioning are for the screenshot pass.
