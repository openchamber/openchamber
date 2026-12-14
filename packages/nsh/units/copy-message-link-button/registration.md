# Copy message link button

## `packages/nsh/harness/Harness.tsx`

```tsx
import { CopyMessageLinkButtonFixture } from "./fixtures/copy-message-link-button";
  ["copy-message-link-button", CopyMessageLinkButtonFixture],
```

## `packages/nsh/reference/react/fixtures/index.ts`

```ts
import { CopyMessageLinkButtonFixture } from "./fixtures/copy-message-link-button";
  ["copy-message-link-button", CopyMessageLinkButtonFixture],
```

## `packages/nsh/ui-units.json`

```json
    "components/chat/message/body/CopyMessageLinkButton.tsx": {
      "module": "src/ui/copy-message-link-button.tsx",
      "exports": {
        "CopyMessageLinkButton": "CopyMessageLinkButton"
      }
    },
```

## `packages/nsh/src/ui/icons/names.json`

```json
  "link",
```

## `packages/nsh/src/ui/icons/index.ts`

```ts
import icon_link from "./link.svg";
  "link": icon_link,
```

## `packages/nsh/DOCUMENTATION.md`

```md
| Copy message link button | `packages/ui/src/components/chat/message/body/CopyMessageLinkButton.tsx` | `src/ui/copy-message-link-button.tsx`: icon-only button, translated label and tooltip, mouse, keyboard and touch activation | HTML form semantics have no NSH counterpart. The native tooltip cannot receive pointer input, so it has no hover corridor into the bubble. |
```

## Lifted props

None. `onCopyLink` is the original React callback.

## Needs from other units

None. The NSH button primitive does not expose raw touch events or an attached tooltip. This unit uses a pressable view to anchor the shared tooltip directly and stop pointer-down propagation.

## Fixture coverage

The button has no disabled, loading, error, or selected branch. The base, narrow and RTL frames use the real Ukrainian translation. The open and dismissed tooltip states are driven through the gestures in `interactions.json`. Its step format has no touch hold, so the headless behavior test drives the touch gesture separately. The React module has no colocated tests.
