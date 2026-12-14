# Timeline dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { TimelineDialogFixture } from "./fixtures/timeline-dialog";
import { timelineDialogStates } from "../src/ui/timeline-dialog.states";

  ["timeline-dialog", TimelineDialogFixture],
  ...timelineDialogStates.map(({ id }) => [id, TimelineDialogFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { TimelineDialogFixture } from "./timeline-dialog";
import { timelineDialogStates } from "../../../src/ui/timeline-dialog.states";

  ["timeline-dialog", TimelineDialogFixture],
  ...timelineDialogStates.map(({ id }) => [id, TimelineDialogFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/chat/TimelineDialog.tsx": {
      "module": "src/ui/timeline-dialog.tsx",
      "exports": {
        "TimelineDialog": "TimelineDialog"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "arrow-go-back",
  "time",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_arrow_go_back from "./arrow-go-back.svg";
import icon_time from "./time.svg";
  "arrow-go-back": icon_arrow_go_back,
  "time": icon_time,
```

## packages/nsh/DOCUMENTATION.md

```md
| Timeline dialog | `packages/ui/src/components/chat/TimelineDialog.tsx` | `src/ui/timeline-dialog.tsx`: searchable prompts, date groups, history paging, turn navigation, and row actions | The host supplies folded prompt text and history retention because the browser sync context and preview helpers are outside the shared module registry. |
```

## Lifted props

| Prop | React source | Default |
|---|---|---|
| `sessionSelection` | `components/chat/chatColumnSession.ts`, `useChatSessionSelection` | The current session and directory from `sync/session-ui-store.ts`. An explicit null session suppresses the dialog. |
| `prompts` | `sync/sync-context.tsx`, `components/chat/lib/promptPreviews.ts`, `components/chat/lib/messagePreview.ts`, `lib/source-control/providers/registry.ts` | No loaded prompts. The host supplies the folded prompt IDs, timestamps, searchable text and localized previews. The dialog invokes the reader only while open. |
| `syncDirectory` | `sync/sync-context.tsx`, `useSyncDirectory` | The selected session's directory takes precedence. With neither directory, the dialog skips the history lease. |
| `retainSessionHistory` | `sync/sync-context.tsx`, `useSessionMessageLoader` | No lease. A host-supplied lease is released on close or when the session or directory changes. |
| `deviceInfo` | `lib/device.ts`, `useDeviceInfo` | The host idiom distinguishes desktop, phone and tablet. |

`revertToMessage` and `forkFromMessage` are optional action overrides. Both default to the actions from the admitted `sync/session-ui-store.ts`.

## Needs from other units

- `input/input.tsx` does not expose `submitBehavior`. The timeline handles hardware Enter while search has focus to keep focus after an empty or declined result. The host's software keyboard uses the shared input's submit behavior.

The fixture opens one modal state at a time. Select a state by its registered unit name or the `state` parameter and use its `width` for the viewport. The translated state uses the Arabic catalogs in both fixtures.
