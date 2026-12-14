import * as React from "react";

import { RecoveryScreen } from "@/components/onboarding/RecoveryScreen";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { recoveryScreenState } from "../../../src/ui/recovery-screen.states";

const state = recoveryScreenState(new URLSearchParams(location.search).get("unit") ?? undefined);
const noop = () => undefined;

export function RecoveryScreenFixture() {
  const [frame, setFrame] = React.useState<HTMLDivElement | null>(null);
  React.useLayoutEffect(() => {
    frame?.firstElementChild?.setAttribute("data-testid", state.id);
  });
  return (
    <div ref={setFrame} dir={state.direction} style={{ width: state.frame.width, height: state.frame.height, position: "relative", overflow: "hidden" }}>
      <I18nProvider>
        <TooltipProvider>
          <RecoveryScreen
            variant={state.variant}
            hostUrl={state.hostUrl}
            hostLabel={state.hostLabel}
            showRemoteForm={state.showRemoteForm}
            isRetrying={state.isRetrying}
            localAvailable={state.localAvailable}
            onRetry={noop}
            onChooseRemote={noop}
            onCloseRemoteForm={noop}
            onEnterLocalSetup={noop}
          />
        </TooltipProvider>
      </I18nProvider>
    </div>
  );
}
