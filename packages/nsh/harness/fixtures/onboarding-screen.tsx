import { host, View } from "nsh";

import { OnboardingScreen } from "../../src/ui/onboarding-screen";
import { ONBOARDING_FRAME, ONBOARDING_RECOVERY_HOST, onboardingStateOf } from "../../src/ui/onboarding-screen.states";
import { probe } from "../probe";

export function OnboardingScreenFixture() {
  const state = onboardingStateOf(String(host.params.state ?? ""));
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ ...ONBOARDING_FRAME, direction: state.direction }}>
      <View testID={state.id} class="flex-1">
        <OnboardingScreen
          mode={state.mode}
          localAvailable={state.localAvailable}
          recoveryVariant="missing-default-host"
          recoveryHostUrl={ONBOARDING_RECOVERY_HOST.url}
          recoveryHostLabel={ONBOARDING_RECOVERY_HOST.label}
          onBack={probe(`${state.id}-back`)}
          onCliAvailable={probe(`${state.id}-cli`)}
          onEnterLocalSetup={probe(`${state.id}-local-setup`)}
        />
      </View>
    </View>
  );
}
