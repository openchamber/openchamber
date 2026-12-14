# change-row registration

### packages/nsh/harness/Harness.tsx

```tsx
import { ChangeRowFixture } from "./fixtures/change-row";
  ["change-row", ChangeRowFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { ChangeRowFixture } from "./change-row";
  ["change-row", ChangeRowFixture],
```

### packages/nsh/ui-units.json

```json
    "components/views/git/ChangeRow.tsx": {
      "module": "src/ui/change-row.tsx",
      "exports": {
        "ChangeStats": "ChangeStats",
        "ChangeRow": "ChangeRow"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
```

### packages/nsh/src/ui/icons/index.ts

Written by `node tools/icons.mjs`; `src/ui/icons/arrow-go-back.svg` is committed.

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
  "arrow-go-back": icon_arrow_go_back,
```

### packages/nsh/DOCUMENTATION.md

```md
| Change row | `views/git/ChangeRow.tsx` | `src/ui/change-row.tsx`: `ChangeStats` and `ChangeRow`: the status letter in its change's color and named by it, the file type icon, the path (`ChangedPathLabel`, or file names only with the rename arrow), stats that give way to revert and stage/unstage on hover or focus within, the reverting spinner and disabled revert, the action at the start, selection, indentation; a press opens the diff, Space on the focused row acts, Return opens; on the phone a long press reverts and the revert button is for screen readers only | The grid that stacks the stats and the buttons in one cell is a container as wide as the wider of them with the buttons over its end, and hidden parts are transparent rather than `invisible`, so the transparent buttons still take a press; `md:` applies off the phone (`isMobile`), not by window width; `changesTree.ts`'s `changedPathName` is not admitted, so the unit cuts the name with the same one-line rule |
```

## Lifted props

- `isMobile?: boolean` stands for `useDeviceInfo().isMobile` of `lib/device.ts`. Absent: the desktop row.
- `lib/longPress.ts`'s `longPressHandlers(onRevert)` is NSH's own `onLongPress` on the row; nothing lifted.

## Needs from other units

- `file-type-icon` (W5): `FileTypeIcon` with React's props (`filePath`, `className`), imported from `./file-type-icon`.
- Shared modules: admit `components/views/git/changesTree.ts` (`changedPathName`), so the unit imports it instead of its one-line copy.
