import * as React from "react";

import { OnboardingScreen } from "@/components/onboarding/OnboardingScreen";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { ONBOARDING_FRAME, ONBOARDING_RECOVERY_HOST, onboardingStateOf } from "../../../src/ui/onboarding-screen.states";
import { PortalsInFixture } from "./portals";

const state = onboardingStateOf(new URLSearchParams(window.location.search).get("state"));
const noop = () => undefined;

export function OnboardingScreenFixture() {
  React.useLayoutEffect(() => {
    document.documentElement.dir = state.direction;
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <PortalsInFixture />
        <div dir={state.direction} style={{ ...ONBOARDING_FRAME, display: "flex", flexDirection: "column" }}>
          <div data-testid={state.id} style={{ flex: 1, display: "flex", flexDirection: "column" }}>
            <OnboardingScreen
              mode={state.mode}
              localAvailable={state.localAvailable}
              recoveryVariant="missing-default-host"
              recoveryHostUrl={ONBOARDING_RECOVERY_HOST.url}
              recoveryHostLabel={ONBOARDING_RECOVERY_HOST.label}
              onBack={noop}
              onCliAvailable={noop}
              onEnterLocalSetup={noop}
            />
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
