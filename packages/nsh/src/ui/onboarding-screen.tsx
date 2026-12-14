import { effect, signal } from "nsh";

import type { RecoveryVariant } from "@/components/onboarding/DesktopConnectionRecovery";

import { ChooserScreen } from "./chooser-screen";
import { LocalSetupScreen } from "./local-setup-screen";
import { RecoveryScreen } from "./recovery-screen";

export type OnboardingScreenMode = "first-launch" | "local-setup" | "recovery";

export type OnboardingScreenProps = {
  onBack?: () => void;
  onCliAvailable?: () => void;
  mode?: OnboardingScreenMode;
  recoveryVariant?: RecoveryVariant;
  recoveryHostUrl?: string;
  recoveryHostLabel?: string;
  recoveryHostId?: string;
  onEnterLocalSetup?: () => void;
  onChooseRemote?: () => void;
  localAvailable?: boolean;
};

export function OnboardingScreen(props: OnboardingScreenProps) {
  const showRecoveryRemoteForm = signal(false);
  const recoveryEnteredLocalSetup = signal(false);

  effect(() => {
    void props.mode;
    void props.recoveryVariant;
    void props.recoveryHostUrl;
    void props.recoveryHostLabel;
    recoveryEnteredLocalSetup.set(false);
    showRecoveryRemoteForm.set(false);
  });

  return () => {
    const localAvailable = props.localAvailable ?? true;
    const effectiveMode = recoveryEnteredLocalSetup() ? "local-setup" : props.mode ?? "first-launch";

    if (effectiveMode === "recovery") {
      return (
        <RecoveryScreen
          variant={props.recoveryVariant ?? "missing-default-host"}
          hostUrl={props.recoveryHostUrl}
          hostLabel={props.recoveryHostLabel}
          hostId={props.recoveryHostId}
          onChooseRemote={() => showRecoveryRemoteForm.set(true)}
          showRemoteForm={showRecoveryRemoteForm()}
          onCloseRemoteForm={() => showRecoveryRemoteForm.set(false)}
          onSwitchToLocalFromRemote={() => {
            showRecoveryRemoteForm.set(false);
            recoveryEnteredLocalSetup.set(true);
          }}
          onEnterLocalSetup={() => {
            recoveryEnteredLocalSetup.set(true);
            props.onEnterLocalSetup?.();
          }}
          localAvailable={localAvailable}
        />
      );
    }

    if (effectiveMode === "local-setup") {
      return (
        <LocalSetupScreen
          onBack={() => {
            if (recoveryEnteredLocalSetup()) recoveryEnteredLocalSetup.set(false);
            else props.onBack?.();
          }}
          onCliAvailable={props.onCliAvailable}
          isFromRecovery={recoveryEnteredLocalSetup()}
          onSwitchToRemote={() => showRecoveryRemoteForm.set(true)}
        />
      );
    }

    return <ChooserScreen onCliAvailable={props.onCliAvailable} localAvailable={localAvailable} />;
  };
}
