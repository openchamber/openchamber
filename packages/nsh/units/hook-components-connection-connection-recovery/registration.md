# connectionRecovery

`src/ported/components/connection/connectionRecovery.ts` shares the original recovery store and flag readers with `watchConnectionRecovery`. Existing chat hooks can keep importing the flags from `@/components/connection/connectionRecovery`; they see the same state as the native views.

`connection-notice-host` registers a native slot setter through the ported `registerConnectionNoticeHost` and releases it on cleanup. `server-unavailable-screen` reads the slot with `useHook(useConnectionNoticeHost)` and places the notice by calling the setter. Clearing the notice passes `null`; if no slot is registered the screen keeps its normal fallback. This replaces the `HTMLElement` and `createPortal` contract. A stale registration cannot clear a newer host, including a repeated registration of the same slot.

## packages/nsh/shared-modules.json

```json
    "components/connection/connectionRecovery.ts": {
      "tests": [
        "../../nsh/tools/shared-ts/cases/components/connection/connectionRecovery.cases.js"
      ],
      "cases": 2
    },
```

The original module imports only Zustand and has no DOM operations; the element type is used only in the React notice slot. Shared cases cover recovery flags, and the ported tests exercise native slot ownership and replacement. The availability screen and chat consumers own their own rendering tests.
