# Shared trust confirmation registration

## `packages/nsh/harness/Harness.tsx`

```tsx
import { SharedTrustConfirmDialogFixture, sharedTrustConfirmDialogFixtures } from "./fixtures/shared-trust-confirm-dialog";

  ["shared-trust-confirm-dialog", SharedTrustConfirmDialogFixture],
  ...sharedTrustConfirmDialogFixtures,
```

## `packages/nsh/reference/react/fixtures/index.ts`

```tsx
import { SharedTrustConfirmDialogFixture, sharedTrustConfirmDialogFixtures } from "./shared-trust-confirm-dialog";

  ["shared-trust-confirm-dialog", SharedTrustConfirmDialogFixture],
  ...sharedTrustConfirmDialogFixtures,
```

## `packages/nsh/ui-units.json`

```json
    "components/projects/SharedTrustConfirmDialog.tsx": {
      "module": "src/ui/shared-trust-confirm-dialog.tsx",
      "exports": {
        "SharedTrustConfirmDialog": "SharedTrustConfirmDialog"
      }
    },
```

## `packages/nsh/DOCUMENTATION.md`

```markdown
| Shared trust confirmation | `projects/SharedTrustConfirmDialog.tsx` | `src/ui/shared-trust-confirm-dialog.tsx`: previews shared commands and reports the choice to the host | The host owns the pending request, command resolution and trust persistence. Native scroll is confined to the command list. The shared dialog still supplies an English close label. |
```

## Lifted props

- `request` is the display portion of `getSharedTrustConfirmationSnapshot()` and `subscribeSharedTrustConfirmation()` in `@/lib/sharedTrustConfirmation`. The host updates it reactively. Without a request the dialog is closed.
- `settleSharedTrustConfirmation` is the answer callback from that same module. The host clears or replaces the request and handles execution and persistence after settlement. Without the callback there is no side effect.
- `sheet` provides the host's mobile-dialog decision. The React dialog gets it from `useDeviceInfo()` and `useTabletLayout()` in `@/lib/device`; the native dialog defaults to the centered desktop layout.

## Needs from other units

- `dialog/dialog` owns the close button. It needs a translated accessible label and a forwarded test ID for that control. Until then the test finds it by its shared English label. The host also owns hiding the rest of the app from assistive technology while the modal is open.
- `dialog/dialog` would need a scrollable popup to move the header and footer with overflowing content as React does. This unit scrolls the command list and keeps the decision controls reachable.
- `button` has no per-control `autoFocus`. The dialog's `autoFocus` focuses its first control, which is the skip button.

## Fixture lanes

Each state has a fixture alias so only one request is active at once, as in the real React store. Capture the `narrow` alias at a 390 × 800 viewport on both platforms so the real responsive classes take effect. The `rtl` alias uses the Arabic catalog.

The React fixture opens worktree requests through the shared confirmation service with a fixture-only project config response. The native tests assert the choice at the host boundary; recording the trust hash and resolving the host's worktree commands stay with that service.
