# Multi-file diff entry

## `packages/nsh/harness/Harness.tsx`

```tsx
import { MultiFileDiffEntryFixture } from "./fixtures/multi-file-diff-entry";
  ["multi-file-diff-entry", MultiFileDiffEntryFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { MultiFileDiffEntryFixture } from "./multi-file-diff-entry";
  ["multi-file-diff-entry", MultiFileDiffEntryFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/views/diffView/MultiFileDiffEntry.tsx": {
      "module": "src/ui/multi-file-diff-entry.tsx",
      "exports": {
        "MultiFileDiffEntry": "MultiFileDiffEntry"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "edit",
```

## `packages/nsh/src/ui/icons/index.ts`

```tsx
import icon_edit from "./edit.svg";
  "edit": icon_edit,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Multi-file diff entry | `components/views/diffView/MultiFileDiffEntry.tsx` | `src/ui/multi-file-diff-entry.tsx` | The host owns local Git reads and mutations, cached data, comments and pointer mode. Sticky positioning and the header action fade need support from the containing surface. |
```

## Lifted props

- `cachedDiff` and `readLocalDiff`: Git store, runtime Git API, `GitPathUnavailableError` handling and patch helpers. The host returns a typed failure or rendered diff payload and canonical hunk handles. When a full-context read also needs hunk actions, it must compare the display and canonical patches and decline stale anchors. The host owns cache registration and clearing `path_not_found` status; the entry owns the deadline, retry and disposal.
- `applyHunk`: runtime Git API plus status refresh. The host must perform the exact requested action on the supplied directory/path and refresh on success. The entry owns confirmation and refuses obsolete input after a scope change.
- `wholeFileComment`: `useWholeFileComment`; the host supplies `isOpen`, the action, the editor and existing cards. On a fresh row there are no editor or cards.
- `hasTouchOnlyPointer`: `useDeviceInfo`; false defaults to desktop-style interactive actions. Use the browser's touch emulation for the React touch fixture.
- `suspendHiddenViewer`, `zoneClosing`: desktop and close context; the host says whether hidden entries can suspend.
- `reviewShortcut`: resolves and formats the effective review shortcut in the host. Without it the review control still works by press.

## Integration notes

- The non-compact sibling units keep their React prop names; `registerSectionRef` and `headerRef` now take NSH `ViewRef`, and `retentionRef` is a callback. Scroll offsets and ref identity remain the list owner's responsibility.
- Native action reveals use an opaque background, hover and keyboard-visible focus. The CSS gradient mask measured by `ResizeObserver`, browser backdrop blur and review-only `data-*` attributes are not carried over. The parent needs native sticky header support when stacking entries.
- `MultiFileDiffEntry.largeFull.test.tsx` maps to the ordered approvals and full-file Find test. It checks zero full reads until the patch is approved, no full-context Find while the full result waits, and exactly one full read after both approvals.
- Hunk and comment end-to-end interactions depend on `InlineDiffViewer`, `HunkActions` and the host's comment controller; these child paths do not yet have paired controls in the fixture.
