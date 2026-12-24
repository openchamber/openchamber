# useMachineCheckoutNavigation for NSH

NSH runs `packages/ui/src/hooks/useMachineCheckoutNavigation.ts` unchanged through `useHook`.

| Export | Used by |
|---|---|
| `revealMachineCheckout` | `src/app/settings-pages/remote-instances-host.tsx` |
| `useOnMachineCheckoutReveal` | `src/app/sidebar/index.tsx`, `src/ui/mobile-sessions-sheet.tsx` (both reset search), `src/app/mobile-shell/MobileShellView.tsx` (opens the sheet) |
| `useRevealMachineCheckoutInTree` | `src/app/sidebar/collection.ts` |
| `useScrollToMachineCheckout` | `src/ui/machine-checkout-scroll.ts`, for `session-project-scroller.tsx` and `mobile-session-list.tsx` |

`useScrollToMachineCheckout` reads `clientHeight` to skip a hidden list. NSH has no such element, so `machine-checkout-scroll.ts` passes a stand-in once the list's scroller is mounted and `null` before that; both lists mount only when shown.

## Tests

`tests/app/sidebar-checkout.test.tsx` covers the desktop and phone lists.
