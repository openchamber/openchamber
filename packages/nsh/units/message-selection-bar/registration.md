# message-selection-bar registration

### packages/nsh/harness/Harness.tsx

```ts
import { MessageSelectionBarFixture } from "./fixtures/message-selection-bar";
  ["message-selection-bar", MessageSelectionBarFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { MessageSelectionBarFixture } from "./message-selection-bar";
  ["message-selection-bar", MessageSelectionBarFixture],
```

### packages/nsh/src/ui/icons/names.json

```json
  "image-download",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_image_download from "./image-download.svg";
  "image-download": icon_image_download,
```

### packages/nsh/ui-units.json

```json
    "components/chat/messageSelection/MessageSelectionBar.tsx": {
      "module": "src/ui/message-selection-bar.tsx",
      "exports": {
        "MessageSelectionBar": "MessageSelectionBar"
      }
    },
```

### packages/nsh/DOCUMENTATION.md

```md
| message-selection-bar | `components/chat/messageSelection/MessageSelectionBar.tsx` | `src/ui/message-selection-bar.tsx` | The bar uses the composer's native surface. Its caller supplies selection, export and recording; the bar owns busy state and toasts. The dark theme's sheen and React's console logging are not ported. Dialogs and menus take Escape before the bar does. |
```

## Lifted props

- `selectedCount`: `useMessageSelectionKeys(sessionId).size` (`stores/useMessageSelectionStore`, not admitted).
- `onEnd`: `useMessageSelectionStore.getState().end(sessionId)`; Escape calls it too.
- `exportSelection`: React's `resolveUnits` and export (`useLoadedSessionMessageRecords`, `useSessionMessageRecordsForExport` from `sync/use-sync`; `pickSelectedUnits`, `copySelectionMarkdown`, `saveSelectionImage` from `components/chat/messageSelection/selectionExport`; the theme from `useOptionalThemeSystem`; `useRuntimeAPIs().vscode`; the transcript column's width and syntax style), with `endSelection` after a finished export. It resolves to `done`, `canceled` (the save dialog was closed), `missing` (some selected messages are gone; React also retains the rest), `stale` (the selection changed meanwhile) or `copyFailed`; a throw shows React's failure toast.
- `recording`: `useOwnSlotComposerRecording()` (`lib/dictation/composerRecording`).

## Needs from other units

- dictation-status-controls: `DictationStatusControls` with React's `view`, `actions`, `buttonClassName` (here an NSH class string for a ghost icon button).

The recording fixture publishes a slot and recording snapshot into React's recording store and passes the same snapshot to NSH. Both fixtures hold exports pending so the disabled buttons can be compared. `case=message-selection-bar-selected` isolates one bar for keyboard checks. The native tests require the tagged React parts and check the selected export kind, no duplicate export while pending, cancel, Escape, and the recording buttons' accessible names. No React test mounts the bar.
