# Space status registration

## packages/nsh/harness/Harness.tsx

```tsx
import { SpaceStatusLinesFixture } from "./fixtures/space-status";
  ["space-status", SpaceStatusLinesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { SpaceStatusLinesFixture } from "./space-status";
  ["space-status", SpaceStatusLinesFixture],
```

## packages/nsh/ui-units.json

```json
    "components/session/spaces/SpaceStatus.tsx": {
      "module": "src/ui/space-status.tsx",
      "exports": {
        "SpaceStatusLines": "SpaceStatusLines",
        "SpaceStatusMark": "SpaceStatusMark"
      }
    },
```

## packages/nsh/src/ui/icons/names.json

```json
  "alert",
  "stop",
```

## packages/nsh/src/ui/icons/index.ts

```ts
import icon_alert from "./alert.svg";
import icon_stop from "./stop.svg";
  "alert": icon_alert,
  "stop": icon_stop,
```

## packages/nsh/DOCUMENTATION.md

```md
| Space status | `session/spaces/SpaceStatus.tsx` | `src/ui/space-status.tsx`: status lines, compact marks and action buttons | The caller supplies isolated-space data, derived conditions, failure reasons and action callbacks until their modules are admitted. The unit does not own the dialogs or run requests itself. |
```

## Lifted props

Both exports accept these optional results for the current `spaceId`:

| Prop | Source | Default |
|---|---|---|
| `entry`, `mark`, `action` | `lib/spaces/spaces-store` selectors for `journey`, `spaces` and `actions` | No record for the space. |
| `spaceCondition` | `spaceConditionOf` from `lib/spaces/space-repair` | No repair condition. |
| `spaceAccessNotice` | `spaceAccessNoticeOf` from `lib/spaces/space-access` | No access notice. Explicit access failures in the entry still show. |
| `providerGrants` | Map of provider ID to `providerGrantOf` result from `lib/spaces/spaces-api` | No matching grant, so renewal uses the provider-key wording. |
| `centered` (lines only) | React's `items-center` on the list, which `SpaceChatPlaceholder` passes. NSH measures a wrapped line at one line's height in a centered column, so each row is centered in a horizontal wrapper. | Rows start at the leading edge. |
| `spaceFailureText` | Localized `spaceFailureText` from `components/session/spaces/spaceFailureText` | The generic failure reason includes the original message or code. If creation has no failure record, it says the reason is unknown. |

`spaceFailureText.creation` formats `entry.failure`; `.action` formats the current repair or delete failure. `.access` follows `entry.accessFailures` order, with `{ name }` set to the shared login name, catalog name or provider ID. Recompute these results when the locale or records change.

`SpaceStatusLines` also accepts `runSpaceAction` from `lib/spaces/space-repair` and `openDeleteDialog`, `openAccessDialog` and `openSetupOutputDialog` from `lib/spaces/spaces-store`. An omitted callback leaves the control and its `onAction` notification in place, without dispatching the missing operation. Failed creation deletes directly; repair rows request the delete dialog. Settings uses the shared UI store.

## Needs from other units

None. The shared Button owns click and keyboard activation, including Enter and Space. Its native press targets the nearest handler, so a status action does not activate the surrounding row.

## Fixture verification

The gallery defaults to all states. `state=<state-id>` selects one frame for interactions; `locale=ar` uses the Arabic catalog on either fixture. The React fixture seeds the real stores and leaves space requests pending, so action tests can inspect busy states without contacting a server. A fixture marker records `onAction`; the native tests also assert the destination and arguments. Busy and hidden rows have no disabled substitute in React. There are no colocated React tests for this module.
