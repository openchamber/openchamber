# Welcome account link hook registration

Native module: `packages/nsh/src/ported/hooks/useWelcomeAccountLinks.ts`.

- `mobile-machine-list` provides the account section's `ViewRef` in place of `HTMLElement` and hosts this hook under `useHook`. Native `reveal` scrolls the selected section to the vertical end, keeping the horizontal movement minimal and the transition animated.
- The third argument is the native deep-link router's `routeAccountLinksToWelcome` operation. It accepts a callback, immediately delivers any queued account intent, and returns an unsubscribe function. This is the existing `subscribeWelcomeLinks` binding on the native `mobile-machine-list`; the host owns account availability, offline eligibility, intent parsing, and the queue. No binding means there is no welcome link registration.
- The hook detaches on disable or unmount and reads the current section ref at the time of navigation. The tests check pre-mount delivery, later links, the exact reveal options, no action without a section, and cleanup. The account routing and filtering tests in `apps/deepLinkNavigation.test.ts` still belong to the router.
