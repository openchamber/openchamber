# collapsed-activity-indicator registration

## packages/nsh/harness/Harness.tsx

```
import { CollapsedActivityIndicatorFixture } from "./fixtures/collapsed-activity-indicator";
  ["collapsed-activity-indicator", CollapsedActivityIndicatorFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { CollapsedActivityIndicatorFixture } from "./collapsed-activity-indicator";
  ["collapsed-activity-indicator", CollapsedActivityIndicatorFixture],
```

## packages/nsh/src/ui/icons/names.json

```
  "shield",
```

## packages/nsh/src/ui/icons/index.ts

```
import icon_shield from "./shield.svg";
  "shield": icon_shield,
```

## packages/nsh/ui-units.json

```json
    "components/session/sidebar/sessions/collapsedActivityIndicator.tsx": {
      "module": "src/ui/collapsed-activity-indicator.tsx",
      "exports": {
        "CollapsedActivityIndicator": "CollapsedActivityIndicator",
        "CollapsedSessionActivityIndicator": "CollapsedSessionActivityIndicator"
      }
    },
```

(`node tools/icons.mjs` writes `shield.svg`, which is committed.)

## packages/nsh/DOCUMENTATION.md

```md
| CollapsedActivityIndicator, CollapsedSessionActivityIndicator | `components/session/sidebar/sessions/collapsedActivityIndicator.tsx` | `src/ui/collapsed-activity-indicator.tsx` | The resolved collapsed state of a session group (`useCollapsedSessionActivityState`, which reads the global session statuses and messages) is the optional `state` prop of `CollapsedSessionActivityIndicator`; without it the unit resolves the state itself from `nodes` and `blockingSessionIds`. The permission and question marks are `role="image"` views with React's labels. |
```

## Lifted props

| Prop | Stands for |
|---|---|
| `CollapsedSessionActivityIndicator.state` | `useCollapsedSessionActivityState({ nodes, blockingSessionIds })` of `components/session/sidebar/sessions/collapsedActivityState`, a shared module (`shared-modules.json`); absent: the unit derives it from `nodes` and `blockingSessionIds` with that hook |

## Needs from other units

- `row-mark-tooltip`: `RowMarkTooltip` with `label` and children (React's takes children here, though the codemod reads its type as childless).
- `session-activity-indicator`: `SessionActivityIndicator` with `state`, `className`, `tooltip`.

## Fixture notes

`CollapsedSessionActivityIndicator` has a state per value React's hook resolves to (active through a busy subtask, unread, a permission asked by a session listed only as blocking, a pending question) plus the empty group. The React fixture reaches them through the real hook by seeding the global session status, global sessions and global blocking request stores once on mount; the NSH fixture passes the resolved value as `state`.
