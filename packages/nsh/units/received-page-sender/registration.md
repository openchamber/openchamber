## `packages/nsh/harness/Harness.tsx`

```tsx
import { ReceivedPageSenderFixture } from "./fixtures/received-page-sender";
  ["received-page-sender", ReceivedPageSenderFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { ReceivedPageSenderFixture } from "./received-page-sender";
  ["received-page-sender", ReceivedPageSenderFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/sharePages/received/ReceivedPageSender.tsx": {
      "module": "src/ui/received-page-sender.tsx",
      "exports": {
        "ReceivedPageSender": "ReceivedPageSender"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "alert",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_alert from "./alert.svg";
  "alert": icon_alert,
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Received page sender | `components/chat/sharePages/received/ReceivedPageSender.tsx` | `src/ui/received-page-sender.tsx` | The translated sender line uses native automatic writing direction for React's `dir="auto"`. The component has no React tests of its own. |
```

## Lifted props

None. The existing required `sender` prop keeps the shape of `ReceivedPageSender` from `packages/ui/src/lib/received-pages/api.ts`. The port declares it structurally and uses no API logic.

## Fixture choices

Both fixtures load the French catalog before capture. The RTL frame mirrors the layout and uses an Arabic sender name inside the French label. The unit is read-only and has no interaction script.
