# mobile-comparison-file-list registration

## packages/nsh/harness/Harness.tsx

```
import { MobileComparisonFileListFixture } from "./fixtures/mobile-comparison-file-list";
  ["mobile-comparison-file-list", MobileComparisonFileListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { MobileComparisonFileListFixture } from "./mobile-comparison-file-list";
  ["mobile-comparison-file-list", MobileComparisonFileListFixture],
```

## packages/nsh/ui-units.json

```json
    "apps/MobileComparisonFileList.tsx": {
      "module": "src/ui/mobile-comparison-file-list.tsx",
      "exports": {
        "MobileComparisonFileList": "MobileComparisonFileList"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Mobile comparison file list | `apps/MobileComparisonFileList.tsx` | `src/ui/mobile-comparison-file-list.tsx` on the landed scrollable overlay and changed-path label, `file-type-icon` and `change-row`'s `ChangeStats`: a 44 pt touch row per file with the status letter in its colour, the file icon, the name-first path (with the old path of a rename or copy) and the change counts; the scroll position remembered by `memoryKey` | The `<ul>` is a view with the list role; a row's accessible name is its change and path (React's button reads its contents). `touch-manipulation` has no NSH counterpart (no double-tap zoom to cancel) |
```

## Lifted props

None.

## Needs from other units

- `file-type-icon` (W5, not written yet): `FileTypeIcon` (`filePath`, `class`).
- `change-row` (not written yet): `ChangeStats` (`insertions`, `deletions`, `hideZero`).

## Fix pass

- New state in both fixtures: `mobile-comparison-file-list-other-status` (a status letter React does not name, read and coloured as modified; a long translated path with large counts).
- interactions.json: a pressed row (React's `active:` fill), hover, Return on a focused row, Tab between rows, focus in RTL.
- Behavior test: the accessible name for each change kind and for an unknown status, Return and Space selecting, the empty list's name, scrolling to and selecting a later row; the layout comparison must compare at least one node.
- No React tests exist for this module.
