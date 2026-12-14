## `packages/nsh/harness/Harness.tsx`

```tsx
import { SessionRecapNoteFixture } from "./fixtures/session-recap-spacer";
  ["session-recap-spacer", SessionRecapNoteFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SessionRecapNoteFixture } from "./session-recap-spacer";
  ["session-recap-spacer", SessionRecapNoteFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/SessionRecapSpacer.tsx": {
      "module": "src/ui/session-recap-spacer.tsx",
      "exports": {
        "SessionRecapNote": "SessionRecapNote"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Session recap note | `packages/ui/src/components/chat/SessionRecapSpacer.tsx` | `src/ui/session-recap-spacer.tsx` | The recap eligibility checks and quiet-period timer stay with the caller because `hooks/useSessionAssist.ts` is not shared with NSH. The component receives the resulting `visibleRecap`. The installed iOS web app's typography override belongs to the web shell. No adjacent React tests. |
```

## Lifted props

- `visibleRecap?: string | null` carries `visibleRecap` from `@/hooks/useSessionAssist`. An omitted, null or empty value renders no note. The caller supplies the value for the current `sessionId` and `directory` after applying the recap preference, session status and quiet period.

The reference fixture seeds the real session metadata and live status for busy, new and stale recaps; the NSH fixture receives the corresponding null projection. Both fixtures also toggle the user's recap preference from the same control.
