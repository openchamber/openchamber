## `packages/nsh/harness/Harness.tsx`

```tsx
import { DiffStickyScrollbarFixture } from "./fixtures/diff-sticky-scrollbar";
  ["diff-sticky-scrollbar", DiffStickyScrollbarFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { DiffStickyScrollbarFixture } from "./fixtures/diff-sticky-scrollbar";
  ["diff-sticky-scrollbar", DiffStickyScrollbarFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/DiffStickyScrollbar.tsx": {
      "module": "src/ui/diff-sticky-scrollbar.tsx",
      "exports": {
        "DiffStickyScrollbar": "DiffStickyScrollbar"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Diff sticky scrollbar | `packages/ui/src/components/views/DiffStickyScrollbar.tsx` | `src/ui/diff-sticky-scrollbar.tsx`: a sticky strip with one native horizontal track per overflowing code column | The caller supplies code-column geometry and native scroll refs. Pierre's shadow root, its DOM observers, and its browser scrollbar chrome have no native counterpart. |
```

## Lifted props

- `columns` supplies the current code-column positions, viewport widths, content widths, and native horizontal scroll refs. In React, `components/views/stickyScrollbarBinding.ts` discovers and measures them inside Pierre's shadow root. Publish the measurements after setting `containerRef.current`, replace them when the diff rebuilds or resizes, and clear them on detach. Omit `columns` to leave the bar hidden.
- `containerRef` keeps the React prop name and nullable `current` contract with a native `ViewRef`. A null current container hides the strip. Each column's native `Scroll` owns its offset and should set `scrollbar={false}`. The sticky strip is a sibling of the diff body in the enclosing vertical scroll area.

## Verification notes

- Chromium draws the thumb inside its native scrollbar and exposes no DOM element to tag. The fixtures tag the strip and the visible track bounds. The headless behavior test drives the native track directly, and the shared interaction manifest exercises hover and column updates. The manifest format has no drag step.
- The strip is hidden from assistive technology and does not add a tab stop. Its code columns and fixture buttons have their own input paths. The strip renders no strings, icons, loading indicator, or error state.
