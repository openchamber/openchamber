# account-browser-step registration

## packages/nsh/harness/Harness.tsx

```tsx
import { AccountBrowserStepFixture } from "./fixtures/account-browser-step";
  ["account-browser-step", AccountBrowserStepFixture],
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { AccountBrowserStepFixture } from "./account-browser-step";
  ["account-browser-step", AccountBrowserStepFixture],
```

## packages/nsh/ui-units.json

```json
    "components/auth/AccountBrowserStep.tsx": {
      "module": "src/ui/account-browser-step.tsx",
      "exports": {
        "AccountBrowserStep": "AccountBrowserStep"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| AccountBrowserStep | `packages/ui/src/components/auth/AccountBrowserStep.tsx` | `src/ui/account-browser-step.tsx` | The host supplies the browser step, QR image and problem message keys. Without the QR image the manual code still shows; without a problem key the generic account error shows. Native selection expands to the entire manual code once text is selected. There are no colocated React tests for this component. |
```

## Lifted props

- `qrDataUrl` supplies the image from `@/hooks/useQrDataUrl`, keyed by the link so a result for a previous link cannot appear. It defaults to no image, as while React awaits the QR result or if generation fails.
- `problemMessageKey` supplies the result of `problemKey(reason, tunnel)` from `@/components/auth/accountSignInText` for the current step. Recompute it with the step so a tunnel error cannot show the previous reason. If omitted, the alert uses React's generic account-unavailable key.
- `step` is React's existing prop for the result of `@/hooks/useAccountBrowserStep`. Its owner runs polling and owns retry, cancellation and completion.

## Needs from other units

None. The loader icon and button variants already exist.

Both fixtures include a nonempty link which cannot generate a QR image. React reaches it through the real QR hook; NSH receives an image tagged with a previous link and must continue showing only the manual code. Layout assertions require the panel in every visible state. Empty and complete steps explicitly draw no panel.
