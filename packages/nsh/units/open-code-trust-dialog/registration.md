# OpenCode trust dialog registration

## packages/nsh/harness/Harness.tsx

```tsx
import { OpenCodeTrustDialogFixture, openCodeTrustDialogFixtures } from "./fixtures/open-code-trust-dialog";
  ["open-code-trust-dialog", OpenCodeTrustDialogFixture],
  ...openCodeTrustDialogFixtures,
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { OpenCodeTrustDialogFixture, openCodeTrustDialogFixtures } from "./open-code-trust-dialog";
  ["open-code-trust-dialog", OpenCodeTrustDialogFixture],
  ...openCodeTrustDialogFixtures,
```

## packages/nsh/ui-units.json

```json
    "components/projects/OpenCodeTrustDialog.tsx": {
      "module": "src/ui/open-code-trust-dialog.tsx",
      "exports": {
        "OpenCodeTrustDialog": "OpenCodeTrustDialog"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| OpenCode trust dialog | `components/projects/OpenCodeTrustDialog.tsx` | `src/ui/open-code-trust-dialog.tsx`: grouped assessment, safe initial focus, skip and trust, and a retry after a failed save | The host supplies the assessment and settlement from `lib/opencodeTrust.ts`. Native text uses host line breaking. |
```

## Lifted props

- `request` supplies the directory and assessed items from `getOpenCodeTrustSnapshot` and `subscribeOpenCodeTrust` in `@/lib/opencodeTrust`. Without a request the dialog stays closed.
- `settleOpenCodeTrust` supplies `settleOpenCodeTrust` from `@/lib/opencodeTrust`. The host clears the request on skip or success and replaces it when the assessment changes. Without a handler, the dialog makes no trust decision.

Mount the app's `Toaster` alongside the dialog so the save error is visible.

## Needs from other units

- The landed `DialogContent` does not accept a translated close label or close-button test ID. This unit supplies its own equivalent close control and routes it to Skip through the same pending guard as Escape and the backdrop.
- `DialogDescription` uses host text wrapping. NSH has no direct counterpart for CSS `[overflow-wrap:anywhere]`.

## Fixture states

The base registration opens the normal dialog. Each state ID also selects its own fixture because React has a single pending trust request. Use the state's `width` and `height` as the viewport, including the narrow frame so React's responsive footer takes its narrow layout.

The React fixture supplies an assessment at the fetch boundary. The saving, failure and changed-assessment captures start from a real click on Trust and open, with the response held, failed or replaced in `interactions.json`. The toast itself is rendered by the landed toaster.
