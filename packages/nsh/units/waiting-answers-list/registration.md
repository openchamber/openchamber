# waiting-answers-list registration

### packages/nsh/harness/Harness.tsx

```tsx
import { WaitingAnswersListFixture } from "./fixtures/waiting-answers-list";
  ["waiting-answers-list", WaitingAnswersListFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { WaitingAnswersListFixture } from "./waiting-answers-list";
  ["waiting-answers-list", WaitingAnswersListFixture],
```

### packages/nsh/ui-units.json

```json
    "components/chat/sharePages/WaitingAnswersList.tsx": {
      "module": "src/ui/waiting-answers-list.tsx",
      "exports": {
        "WaitingAnswersSection": "WaitingAnswersSection"
      }
    },
```

### packages/nsh/src/ui/icons/names.json

```json
  "send-plane",
```

### packages/nsh/src/ui/icons/index.ts

```ts
import icon_send_plane from "./send-plane.svg";
  "send-plane": icon_send_plane,
```

### packages/nsh/theme/derived.json

```json
    "oc-group-label": "color-mix(in oklab, var(--foreground) 75%, var(--muted-foreground))",
```

Then `node theme/codegen.mjs`.

### packages/nsh/DOCUMENTATION.md

```md
| Waiting answers | `chat/sharePages/WaitingAnswersList.tsx` | `src/ui/waiting-answers-list.tsx`: `WaitingAnswersSection`, the shared pages still waiting for answers (a region named by its caption; per page its title or Untitled, Open chat, the session title from `useGlobalSessionsStore`, when it was sent on a minute clock, and its `RecipientRow`s); nothing while the list is empty or the feature is off | `formatMoment` and `useMinuteClock` (`recipientTime.ts`, not shared) are the unit's own on NSH's `DateTimeFormat` and a one-minute timer, with React's options; same day is compared on the local date as `toDateString` does. `.oc-group-label` is the derived `oc-group-label` token |
```

## Lifted props

| Prop | Stands for | Absent |
|---|---|---|
| `pages?: WaitingPage[] \| null`, `turnedOff?: boolean` | `useWaitingAnswersStore()` (`components/chat/sharePages/waitingAnswersStore.ts`) | Nothing is drawn, as React before the first load |
| `reload?: () => void \| Promise<void>` | `reloadWaitingAnswers` (same module), given to each `RecipientRow` as `onGroup`, `reload` and `onTurnedOff` | Nothing reloads |

## Needs from other units

- recipient-row: `RecipientRow` with React's props plus `testID`.
