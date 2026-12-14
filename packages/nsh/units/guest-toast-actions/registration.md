# Guest toast actions registration

## packages/nsh/harness/Harness.tsx

```tsx
import { GuestToastActionsFixture } from "./fixtures/guest-toast-actions";
  ["guest-toast-actions", GuestToastActionsFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { GuestToastActionsFixture } from "./guest-toast-actions";
  ["guest-toast-actions", GuestToastActionsFixture],
```

## packages/nsh/ui-units.json

```json
    "components/layout/GuestToastActions.tsx": {
      "module": "src/ui/guest-toast-actions.tsx",
      "exports": {
        "GuestToastActions": "GuestToastActions"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```md
| Guest toast actions | `packages/ui/src/components/layout/GuestToastActions.tsx` | `src/ui/guest-toast-actions.tsx` | NSH has no `status` role. The error is polite live text, and the copy label is polite live text inside the shared button. Browser clipboard fallbacks are replaced by native clipboard access. Toast lifetime stays with the caller. |
```

## packages/nsh/theme/derived.json

```json
    "btn-default-bg-focus": {
      "light": { "over": ["var(--interactive-hover)", "color-mix(in srgb, var(--primary-base) 10%, var(--background))"] },
      "dark": { "over": ["color-mix(in srgb, var(--foreground) 1%, transparent)", "color-mix(in srgb, var(--primary-base) 16%, transparent)"] }
    },
```

Regenerate `packages/nsh/theme/themes/*.theme.json` with the verification batch after applying the derived token. The theme generator runs Chromium. The dark raised button keeps its sheen on focus because `.dark .oc-raised-button` has higher specificity than the generic focus rule.

## Lifted props

- `onCopy?: (text: string) => Promise<boolean>` replaces `@/lib/clipboard`'s `copyTextToClipboard`. It receives the unchanged payload. With no override, NSH writes the system clipboard and reports native failure.

## Verification states

The shared state list supplies the frame and toast request. The scripted states in `interactions.json` drive the real copy and dismiss controls to show their results. Their clipboard stand-ins return success, stay pending or refuse the write without changing the system clipboard. Toast timers and rate limiting are owned by the toast host.
