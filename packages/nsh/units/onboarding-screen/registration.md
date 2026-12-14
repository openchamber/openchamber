# onboarding-screen: registration

### packages/nsh/harness/Harness.tsx

```tsx
import { OnboardingScreenFixture } from "./fixtures/onboarding-screen";
```

```tsx
  ["onboarding-screen", OnboardingScreenFixture],
```

### packages/nsh/reference/react/fixtures/index.ts

```ts
import { OnboardingScreenFixture } from "./onboarding-screen";
```

```ts
  ["onboarding-screen", OnboardingScreenFixture],
```

### packages/nsh/ui-units.json

```json
    "components/onboarding/OnboardingScreen.tsx": {
      "module": "src/ui/onboarding-screen.tsx",
      "exports": {
        "OnboardingScreen": "OnboardingScreen"
      }
    },
```

### packages/nsh/DOCUMENTATION.md (Units table row)

```md
| onboarding-screen | `components/onboarding/OnboardingScreen.tsx` | `src/ui/onboarding-screen.tsx` | Props only. Routes to the chooser, the local setup or the recovery screen as React does: recovery can step into local setup (and back), and the remote form state is reset whenever the mode, recovery variant, host URL or host label changes. `onChooseRemote` stays for React's signature; React does not read it either. The fixture opens one mode per run, chosen by `host.params.state` (React: `?state=`); every mode, the remote-only chooser and RTL recovery are states. |
```

## Lifted props

None.

## Needs from other units

- Not written yet, used with React's names and props: `chooser-screen` (`ChooserScreen`), `local-setup-screen` (`LocalSetupScreen`), `recovery-screen` (`RecoveryScreen`). The recovery-to-local-setup step and the back step are driven from controls inside those screens, so interactions for them wait on those units' `testID`s.
