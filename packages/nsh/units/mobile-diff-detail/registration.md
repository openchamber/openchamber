# mobile-diff-detail registration

## packages/nsh/harness/Harness.tsx

```tsx
import { MobileChangesStateFixture } from "./fixtures/mobile-diff-detail";
```

```tsx
  ["mobile-diff-detail", MobileChangesStateFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { MobileChangesStateFixture } from "./mobile-diff-detail";
```

```ts
  ["mobile-diff-detail", MobileChangesStateFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileDiffDetail.tsx": {
      "module": "src/ui/mobile-diff-detail.tsx",
      "exports": {
        "MobileChangesState": "MobileChangesState",
        "MobileCleanState": "MobileCleanState",
        "MobileDiffDetail": "MobileDiffDetail"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

Each line goes in sorted position:

```json
  "arrow-left",
  "chat-1",
  "checkbox-blank-circle",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_left from "./arrow-left.svg";
import icon_chat_1 from "./chat-1.svg";
import icon_checkbox_blank_circle from "./checkbox-blank-circle.svg";
```

```ts
  "arrow-left": icon_arrow_left,
  "chat-1": icon_chat_1,
  "checkbox-blank-circle": icon_checkbox_blank_circle,
```

The SVG files (written by `node tools/icons.mjs`) are committed.

## packages/nsh/DOCUMENTATION.md (Units table row)

```md
| MobileDiffDetail, MobileChangesState, MobileCleanState | `packages/ui/src/apps/MobileDiffDetail.tsx` | `src/ui/mobile-diff-detail.tsx` | `MOBILE_HEADER_*` classes (`components/ui/mobileHeader.ts`, not admitted) are written in the unit; the header is 56 pt, the default of `var(--oc-header-height, 56px)`, and `touch-manipulation` has no counterpart. `aria-pressed` is the accessibility `selected` state; the header's `title` attributes are not ported. `dir="ltr"` with `oc-ui-start-align` on the file and folder is `writingDirection: "ltr"` with `text-start`. The `data-diff-virtual-*` markers and `disableHorizontal` of the scroll areas are not ported (NSH `Scroll` scrolls one axis). `MobileDiffData` and `ComparisonDiff` are React's types. The module has no React tests of its own. |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `wholeFileComment` (`MobileDiffDetail`) | `useWholeFileComment({ fileLabel, origin })` (`components/comments`, not admitted) | the button shows closed and does nothing; no cards, no editor |
| `scrollToLineTarget` (`MobileDiffDetail`) | `useScrollToLineTarget({ viewerRef, target, revision, onReached })` (`lib/timing/useScrollToLineTarget.ts`, not admitted) | a target line is not scrolled to |
| `cleanLine` (`MobileCleanState`) | `useGitCleanLine(t('mobile.changes.cleanDescription'))` (`components/views/git/useGitCleanLine.ts`, not admitted: the easter-egg line) | `t('mobile.changes.cleanDescription')`, the hook's fallback |

## Fixture

Every state is its own props in a phone-sized frame: loading, a missing file, a nested repository, an untracked folder, a load error with the file marked reviewed, a binary file, a rename without changes, an image, a text diff (drawn by the `pierre-diff-viewer` unit), the clean state, and a Hebrew path with an error right to left. The text diff's body is left out of the height check: its content belongs to the diff viewer unit.

## Needs from other units

- `pierre-diff-viewer`: `PierreDiffViewer` with React's props and a callback `ref` giving `PierreDiffViewerHandle`.
- `office-document-diff`: `OfficeDocumentDiff` with React's props.
