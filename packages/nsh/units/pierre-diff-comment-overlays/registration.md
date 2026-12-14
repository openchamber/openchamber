# pierre-diff-comment-overlays registration

## packages/nsh/harness/Harness.tsx

```tsx
import { PierreDiffCommentOverlaysFixture } from "./fixtures/pierre-diff-comment-overlays";
  ["pierre-diff-comment-overlays", PierreDiffCommentOverlaysFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { PierreDiffCommentOverlaysFixture } from "./pierre-diff-comment-overlays";
  ["pierre-diff-comment-overlays", PierreDiffCommentOverlaysFixture],
```

## packages/nsh/ui-units.json

```json
    "components/comments/PierreDiffCommentOverlays.tsx": {
      "module": "src/ui/pierre-diff-comment-overlays.tsx",
      "exports": {
        "PierreDiffCommentOverlays": "PierreDiffCommentOverlays"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| PierreDiffCommentOverlays | `components/comments/PierreDiffCommentOverlays.tsx` → `src/ui/pierre-diff-comment-overlays.tsx` | The diff owns annotation slots and mounts this component within each slot. Native slot props supply the measurements otherwise read through React's DOM ref. There is no DOM portal, shadow-root lookup or animation-frame retry. |
```

## Lifted props

- `annotationTarget` replaces `diffRootRef`'s annotation lookup and content geometry. It carries the slot's annotation ID, content width and distance to the diff's right edge in points. Mount this component within the native annotation slot. An absent or mismatched slot renders nothing. Once a slot exists, rendering happens in that slot's own subtree without an observer or a retry timer.
- `fallbackMaxWidth` replaces the measured width of the diff root, used only when neither slot width is positive.
- `selectedLineColor` is the selected line's resolved `--diffs-computed-selected-line-bg`; only the edit and selection fields receive it. Omit it when no selected line supplies a color.

## Needs from other units

`inline-comment-card`, `inline-comment-input` and `review-cards` own the markup, focus, keystrokes and accessibility. The draft card needs `testID` on the root and suffixes `-edit` and `-delete` on its icon buttons. The inline input needs the root ID and `-field` on its focused textarea. Edited and new fields take focus on opening; editing or deleting activates a single draft, Escape cancels, and a rejected save leaves the editor open.
