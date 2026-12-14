# Read-only prompt banner registration

## packages/nsh/harness/Harness.tsx

```tsx
import { ReadOnlyPromptBannerFixture, ReadOnlyPromptBannerOfflineFixture } from "./fixtures/read-only-prompt-banner";
  ["read-only-prompt-banner", ReadOnlyPromptBannerFixture],
  ["read-only-prompt-banner-offline", ReadOnlyPromptBannerOfflineFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { ReadOnlyPromptBannerFixture, ReadOnlyPromptBannerOfflineFixture } from "./read-only-prompt-banner";
  ["read-only-prompt-banner", ReadOnlyPromptBannerFixture],
  ["read-only-prompt-banner-offline", ReadOnlyPromptBannerOfflineFixture],
```

## packages/nsh/ui-units.json

```json
    "components/chat/column/ReadOnlyPromptBanner.tsx": {
      "module": "src/ui/read-only-prompt-banner.tsx",
      "exports": {
        "ReadOnlyPromptBanner": "ReadOnlyPromptBanner"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Read-only prompt banner | `chat/column/ReadOnlyPromptBanner.tsx` | `src/ui/read-only-prompt-banner.tsx`: optional leading and action content, Stop and its disconnected state | `data-composer-transient` is a DOM marker used by React's composer inset observer. |
```

## Lifted props

- `offline?: boolean` supplies `useChatActionUnavailable()` from `@/components/connection/connectionRecovery`. Its default is `false`, the store's initial `actionsUnavailable` value.
- `chatWidth` and `paddingScale` supply the chat column width mode and spacing scale normally inherited from `data-chat-width` and `--padding-scale` in React.

## Needs from other units

- The landed `Button` has no tooltip prop to attach the hint and its accessibility description directly to the focusable button. The wrapper anchors the hint and opens it on keyboard focus. The button exposes its own accessible label.

## Fixture capture

Both variants provide a connection toggle to capture the connected and disconnected branches in one fixture. React sets its real connection recovery store, whose value is shared by every banner in the fixture. The open hint uses the hover and keyboard sequences in `interactions.json`.
