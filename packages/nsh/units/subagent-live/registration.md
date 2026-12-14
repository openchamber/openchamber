# Subagent live

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SubagentActivityTextFixture } from "./fixtures/subagent-live";
  ["subagent-live", SubagentActivityTextFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { SubagentActivityTextFixture } from "./subagent-live";
  ["subagent-live", SubagentActivityTextFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/work-status/SubagentLive.tsx": {
      "module": "src/ui/subagent-live.tsx",
      "exports": {
        "SubagentActivityText": "SubagentActivityText",
        "SubagentContextValue": "SubagentContextValue"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Subagent live | `chat/work-status/SubagentLive.tsx` | `src/ui/subagent-live.tsx`: activity and context readouts, timer on the shared clock | The caller supplies directory-scoped activity, context messages, provider limits and the usage tone. The React activity reader reaches browser-only code. |
```

## Lifted props

| Prop | React source and default |
|---|---|
| `activity` | The selected child activity from `sync/sync-context.tsx` and `chat/work-status/subagentActivity.ts`. Supply the activity for `childId` in `directory`, with tool labels formatted as `call` or `lastCall`. Without a sample, the row shows `quiet` or `identity`. |
| `messages` | The child's messages from `sync/sync-context.tsx`. Supply them for the child's resolved read directory (`sync/session-read-directory.ts`), falling back to `directory`. Without messages, no percentage is shown. |
| `providers` | The catalog from `stores/useConfigStore.ts`. Without a matching model, the default context limit applies. |
| `usageTone` | `resolveUsageTone` from `lib/quota`, applied to the rounded context percentage. The readout is muted without a tone. |

## Needs from other units

None.

## Behavior coverage

Neither export has controls. Both fixtures can start the real clock and capture the elapsed-tool, silence, and retry-expiry boundaries. The reference fixture seeds the real directory stores and provider catalog, and uses the real activity selector. Absolute and relative retry targets both count down; the relative delay is anchored to the activity when it arrives. Report parsing and encoded equality remain tests of the reader.
