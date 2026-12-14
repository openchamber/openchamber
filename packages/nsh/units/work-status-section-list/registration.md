# work-status-section-list registration

## packages/nsh/harness/Harness.tsx

```
import { WorkStatusSectionListFixture } from "./fixtures/work-status-section-list";
  ["work-status-section-list", WorkStatusSectionListFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```
import { WorkStatusSectionListFixture } from "./work-status-section-list";
  ["work-status-section-list", WorkStatusSectionListFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/work-status/WorkStatusSectionList.tsx": {
      "module": "src/ui/work-status-section-list.tsx",
      "exports": {
        "WorkStatusSectionList": "WorkStatusSectionList"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| WorkStatusSectionList | `components/chat/work-status/WorkStatusSectionList.tsx` | `src/ui/work-status-section-list.tsx` | The resolved layout orders built-in and installed extension sections, with the same hidden flags and repository gate. The context section subscribes to session records only while visible. Closing keeps extension content present; changing the selected session or directory prevents an old extension action from refreshing the new view. |
```

## Lifted props

- `observeSessionRecord`: the acquire/release operation behind `useSessionRecordDemand`. Takes the active session ID and returns its cleanup. Absent makes no observation.
- `sections`: the optional host arguments of the imported sections, grouped by the section that consumes them. The list sets the authoritative session, directory and visibility itself. `extension` resolves the extension view for the given guest, session and directory.

## Needs from other units

- `work-status-primary-group`: returns the `session` and `repository` section elements through its render function.
- `work-status-goal-row`, `work-status-usage-section`, `work-status-telemetry-section`, `work-status-subagents-section`, `work-status-tasks-section`, `work-status-workflows-section`, `work-status-mcp-section`, `work-status-pinned-section`, `work-status-context-section`, `work-status-extension-section`: section components and their host props.

## React tests mapped

- `WorkStatusSectionList.test.tsx` keeps extension content during the closing fade and changes to a new session while an old action is in flight. The native fixture holds the old action and the next view independently and asserts the old rows and refresh control disappear on the switch, the old result starts no refresh, and the new view displays its own row and control after loading.
- The list owns no controls; focus, keyboard and menus for each section are checked by that section's tests. The lifecycle fixture uses `scenario=source-lifecycle` on both sides.

