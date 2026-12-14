## `packages/nsh/harness/Harness.tsx`

```tsx
import { MessageSelectionMarkFixture } from "./fixtures/message-selection-mark";
  ["message-selection-mark", MessageSelectionMarkFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { MessageSelectionMarkFixture } from "./message-selection-mark";
  ["message-selection-mark", MessageSelectionMarkFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/messageSelection/MessageSelectionMark.tsx": {
      "module": "src/ui/message-selection-mark.tsx",
      "exports": {
        "MessageSelectionMark": "MessageSelectionMark"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Message selection mark | `chat/messageSelection/MessageSelectionMark.tsx` | `src/ui/message-selection-mark.tsx` | The transcript supplies selection and toggle props. Native rows read selection directly for tint; the hidden web span and its data attribute have no native consumer. |
```

## Lifted props

- `selected?: boolean | null` carries `useMessageUnitSelected(sessionId, unitKey)` from `@/stores/useMessageSelectionStore`. Omitted or `null` means no active selection for this mark.
- `onToggle?: (sessionId: string, unitKey: string) => void` carries `useMessageSelectionStore.getState().toggle` from the same module. It runs once for each activation of a visible checkbox and is a no-op when omitted.

## Needs from other units

- `checkbox` exposes a class on its indicator wrapper. The port scales that wrapper to paint the 10 pt glyph at 12 pt. The GTK dump measures the drawn bounds; the untransformed layout box is still 10 pt.
