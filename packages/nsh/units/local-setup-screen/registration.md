# Local setup screen

## packages/nsh/harness/Harness.tsx

```tsx
import { LocalSetupScreenFixture } from "./fixtures/local-setup-screen";
import { localSetupScreenStates } from "../src/ui/local-setup-screen.states";
  ["local-setup-screen", LocalSetupScreenFixture],
  ...localSetupScreenStates.map(({ id }) => [id, LocalSetupScreenFixture] as const),
```

## packages/nsh/reference/react/fixtures/index.ts

```ts
import { LocalSetupScreenFixture } from "./local-setup-screen";
import { localSetupScreenStates } from "../../../src/ui/local-setup-screen.states";
  ["local-setup-screen", LocalSetupScreenFixture],
  ...localSetupScreenStates.map(({ id }) => [id, LocalSetupScreenFixture] as const),
```

## packages/nsh/ui-units.json

```json
    "components/onboarding/LocalSetupScreen.tsx": {
      "module": "src/ui/local-setup-screen.tsx",
      "exports": {
        "LocalSetupScreen": "LocalSetupScreen"
      }
    },
```

## packages/nsh/DOCUMENTATION.md

```markdown
| Local setup screen | `onboarding/LocalSetupScreen.tsx` | `src/ui/local-setup-screen.tsx`: platform-specific install commands, copy feedback, readiness and retry, binary path with administrator pin, and recovery action | The host supplies CLI readiness, configuration reload, file selection and restart. NSH uses its native drag region and clipboard. The HTML code element is a native horizontal scroll view. |
```

## Lifted props

| Prop | Source and default |
|---|---|
| `platform` | React's `navigator.userAgent`; defaults to NSH's OS identity. |
| `isDesktopApp` | `lib/desktop.ts` `isDesktopShell`; defaults to the non-desktop flow. |
| `pinnedBinary` | `stores/useEnterprisePolicyStore.ts` `opencodeBinary`; no administrator pin by default. |
| `requestFileAccess` | `lib/desktop.ts`; no picked path unless the desktop host supplies one. |
| `restartDesktopApp` | `lib/desktop.ts`; the desktop host owns restart. |
| `checkCliAvailability` | `lib/runtime-fetch.ts` `GET /health`; the host returns true if `openCodeRunning` or `isOpenCodeReady` is true. A missing or failing check shows the not-ready message. |
| `reloadConfiguration` | `lib/runtime-fetch.ts` `POST /api/config/reload`; the non-desktop host owns reload. |
| `copyTextToClipboard` | `lib/clipboard.ts`; defaults to NSH's native text clipboard. |

`loadBinaryPath` and `saveBinaryPath` override the shared `lib/persistence.ts` calls. `onOpenDocs` overrides native URL opening. `status` can supply externally managed display state; when omitted, the screen owns the same timers and transitions as React.

## Needs from other units

`ScrollableOverlay` has no `as="code"` or horizontal mode. The install command uses a native horizontal scroll within the landed overlay and has no native HTML code role.

## Fixture selection

`local-setup-screen` is the base state. Both registries expose each state ID as a fixture alias, so each state runs on its own page with its own user agent, desktop bridge, saved settings and enterprise store value. For each interaction, open the state named by `from` before playing its steps.

Both fixtures also accept `case` or `state`. The retry case runs an unavailable check followed by a ready result through the real component; the native assertions verify two checks, one continuation, an enabled check button, and no stale error. No React test mounts `LocalSetupScreen` directly. The copy and guide controls retain their accessible names and receive the visible keyboard focus treatment.
