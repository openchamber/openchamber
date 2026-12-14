# Theme state attributes registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ThemeStateAttributesFixture } from "./fixtures/theme-state-attributes";

  ["theme-state-attributes", ThemeStateAttributesFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```tsx
import { ThemeStateAttributesFixture } from "./theme-state-attributes";

  ["theme-state-attributes", ThemeStateAttributesFixture],
```

## packages/nsh/ui-units.json

```json
    },
    "lib/theme/ThemeStateAttributes.tsx": {
      "module": "src/ui/theme-state-attributes.tsx",
      "exports": {
        "ThemeStateAttributes": "ThemeStateAttributes"
      }
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Theme state attributes | `packages/ui/src/lib/theme/ThemeStateAttributes.tsx` | `src/ui/theme-state-attributes.tsx`: publishes activity, agent and local daypart without rendering a view | NSH has no document root or attribute selectors. The native theme host receives the state through `onThemeStateChange`; it owns applying theme overrides. |
```

## Lifted props

| Prop | Source and default |
|---|---|
| `sessionId`, `sessionDirectory` | `sync/session-ui-store.ts`. The native caller supplies its current selection. An absent session is idle; an absent directory disables scoped request checks. |
| `agentName` | `stores/useConfigStore.ts`. An empty or absent agent clears the agent override. |
| `sessionTurnActivity` | `sync/global-session-status.ts`, result of `useSessionTurnActivity` for the selected session. Defaults to no live turn. |
| `sessionFailed` | `sync/sync-context.tsx`, result of `useSessionSelector` for the selected session's failed outcome. Defaults to false. |
| `hasBlockingPermissions`, `hasBlockingForms` | `sync/sync-context.tsx`, whether `useScopedBlockingPermissions` and `useScopedBlockingForms` return a request in the selected scope. Default to false. |
| `daypart` | A host can fix the daypart for a theme preview. By default the unit uses local time, refreshes at the next boundary, and reschedules when app visibility changes. |

`onThemeStateChange` is the native theme host's sink for the three values React writes to the document root. It receives `undefined` when the unit unmounts or detaches from that sink. `lib/timing/afterDelay.ts` is not imported; the native effect owns and cancels its timeout.

The unit has no controls or text. The fixtures mount the real effects and tag a box only when the observed state matches the named case. The RTL case uses a long Arabic agent name to check that the value reaches the host unchanged.
