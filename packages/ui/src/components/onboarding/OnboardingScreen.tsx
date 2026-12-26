import React from 'react';
import { ChooserScreen } from './ChooserScreen';
import { RecoveryScreen } from './RecoveryScreen';
import type { RecoveryVariant } from './DesktopConnectionRecovery';

type OnboardingScreenMode = 'first-launch' | 'recovery';

type OnboardingScreenProps = {
  onCliAvailable?: () => void;
  mode?: OnboardingScreenMode;
  recoveryVariant?: RecoveryVariant;
  recoveryHostUrl?: string;
  recoveryHostId?: string;
  localAvailable?: boolean;
};

export function OnboardingScreen({
  onCliAvailable,
  mode = 'first-launch',
  recoveryVariant = 'remote-missing',
  recoveryHostUrl,
  recoveryHostId,
  localAvailable = true,
}: OnboardingScreenProps) {
  const [showRecoveryRemoteForm, setShowRecoveryRemoteForm] = React.useState(false);

  React.useEffect(() => {
    setShowRecoveryRemoteForm(false);
  }, [mode, recoveryVariant, recoveryHostUrl]);

  if (mode === 'recovery') {
    return (
      <RecoveryScreen
        variant={recoveryVariant}
        hostUrl={recoveryHostUrl}
        hostId={recoveryHostId}
        onChooseRemote={() => setShowRecoveryRemoteForm(true)}
        showRemoteForm={showRecoveryRemoteForm}
        onCloseRemoteForm={() => setShowRecoveryRemoteForm(false)}
        localAvailable={localAvailable}
      />
    );
  }

  return (
    <ChooserScreen
      onCliAvailable={onCliAvailable}
      localAvailable={localAvailable}
    />
  );
}
