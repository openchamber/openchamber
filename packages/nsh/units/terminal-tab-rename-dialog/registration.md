## packages/nsh/harness/Harness.tsx

```ts
import { TerminalTabRenameDialogFixture } from "./fixtures/terminal-tab-rename-dialog";
import { terminalTabRenameDialogStates } from "../src/ui/terminal-tab-rename-dialog.states";
  ["terminal-tab-rename-dialog", TerminalTabRenameDialogFixture],
  ...terminalTabRenameDialogStates.map(({ id }): [string, typeof TerminalTabRenameDialogFixture] => [id, TerminalTabRenameDialogFixture]),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TerminalTabRenameDialogFixture } from "./terminal-tab-rename-dialog";
import { terminalTabRenameDialogStates } from "../../../src/ui/terminal-tab-rename-dialog.states";
  ["terminal-tab-rename-dialog", TerminalTabRenameDialogFixture],
  ...terminalTabRenameDialogStates.map(({ id }): [string, typeof TerminalTabRenameDialogFixture] => [id, TerminalTabRenameDialogFixture]),
```

## packages/nsh/ui-units.json

```json
    "components/terminal/TerminalTabRenameDialog.tsx": {
      "module": "src/ui/terminal-tab-rename-dialog.tsx",
      "exports": {
        "TerminalTabRenameDialog": "TerminalTabRenameDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Terminal tab rename dialog | `terminal/TerminalTabRenameDialog.tsx` | `src/ui/terminal-tab-rename-dialog.tsx`: controlled dialog, autofocus, trimmed rename, blank-submit dismissal, and cancelling | Select-all on focus needs support from the ported Input. Enter uses native text submission instead of the browser IME key event. No colocated React tests. |
```

## Lifted props

- `bottomSheet` carries the result of `useDeviceInfo().isMobile && !useTabletLayout().enabled` from `@/lib/device`, as read by React's `DialogContent`. Omit it for the centered layout.

## Needs from other units

- `Input` needs to forward native `selectTextOnFocus` to match React's `onFocus` selection. The field takes focus on open through the existing `autoFocus` prop. Enter goes through native `onSubmit`, with no browser `isComposing` or key code to inspect.
- `DialogContent` (landed in this change): its close control is named by React's `dialog.common.actions.close` translation (`إغلاق` in Arabic) and takes `closeTestID`; this unit passes `<testID>-close`, and the React fixture tags `[data-slot="dialog-close"]` with the same id. The interaction matrix presses it (`close-pressed`) and also reaches it by tabbing past Cancel and the disabled Rename action.

## State capture

Each state opens in its own window so that only one modal owns keyboard focus. Both registries accept the full state ID as the unit name. The React fixture also accepts it in a `state` query or hash, and the native fixture accepts it as the `state` host parameter. Use the viewport dimensions in `terminal-tab-rename-dialog.states.ts`; the default capture is `terminal-tab-rename-dialog-base`.
