import React from 'react';
import { isDesktopShell, restartDesktopApp } from '@/lib/desktop';
import { DesktopConnectionRecovery, type RecoveryVariant, type ServerUpdateState } from './DesktopConnectionRecovery';
import { RemoteConnectionForm } from './RemoteConnectionForm';
import { desktopHostsGet, desktopHostsSet, desktopHostUpdateServer, normalizeHostUrl, waitForDesktopHostUpdated } from '@/lib/desktopHosts';
import { runtimeFetch } from '@/lib/runtime-fetch';

type RecoveryScreenProps = {
  variant: RecoveryVariant;
  hostUrl?: string;
  hostId?: string;
  onChooseRemote?: () => void;
  showRemoteForm?: boolean;
  onCloseRemoteForm?: () => void;
  localAvailable?: boolean;
};

export function RecoveryScreen({
  variant,
  hostUrl,
  hostId,
  onChooseRemote,
  showRemoteForm = false,
  onCloseRemoteForm,
  localAvailable = true,
}: RecoveryScreenProps) {
  const persistFirstChoice = React.useCallback(async () => {
    if (!isDesktopShell()) return;

    const config = await desktopHostsGet();
    await desktopHostsSet({
      ...config,
      defaultHostId: 'local',
      initialHostChoiceCompleted: true,
    });
  }, []);

  const handleRecoveryRetry = React.useCallback(async () => {
    if (isDesktopShell()) {
      await restartDesktopApp();
      return;
    }

    await runtimeFetch('/api/config/reload', { method: 'POST' });
  }, []);

  const handleRecoveryUseLocal = React.useCallback(async () => {
    await persistFirstChoice();

    if (isDesktopShell()) {
      await restartDesktopApp();
      return;
    }

    window.location.reload();
  }, [persistFirstChoice]);

  const [serverUpdate, setServerUpdate] = React.useState<ServerUpdateState>({ kind: 'idle' });

  const [updatableHostId, setUpdatableHostId] = React.useState<string | null>(null);
  React.useEffect(() => {
    setUpdatableHostId(null);
    if (variant !== 'remote-incompatible' || !hostId || !isDesktopShell()) return;
    let cancelled = false;
    void desktopHostsGet().then((config) => {
      const host = config.hosts.find((entry) => entry.id === hostId);
      const directUrl = normalizeHostUrl(host?.apiUrl || host?.url || '');
      if (!cancelled && directUrl) setUpdatableHostId(hostId);
    }).catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [variant, hostId]);

  const handleUpdateServer = React.useCallback(async (targetHostId: string) => {
    setServerUpdate({ kind: 'updating' });
    try {
      const result = await desktopHostUpdateServer(targetHostId);
      if (result.status === 'auth') {
        setServerUpdate({ kind: 'auth' });
        return;
      }
      if (result.status === 'failed') {
        setServerUpdate({ kind: 'refused', error: result.error });
        return;
      }
      if (await waitForDesktopHostUpdated(targetHostId) === 'timeout') {
        setServerUpdate({ kind: 'timeout' });
        return;
      }
      if (!await restartDesktopApp()) setServerUpdate({ kind: 'idle' });
    } catch {
      setServerUpdate({ kind: 'timeout' });
    }
  }, []);

  if (showRemoteForm) {
    const prefillUrl = variant === 'remote-wrong-service' ? '' : (hostUrl || '');
    return (
      <RemoteConnectionForm
        onBack={onCloseRemoteForm || (() => onChooseRemote?.())}
        initialUrl={prefillUrl}
        isRecoveryMode={true}
        showInstancePicker={!localAvailable}
      />
    );
  }

  return (
    <DesktopConnectionRecovery
      variant={variant}
      hostUrl={hostUrl}
      onRetry={handleRecoveryRetry}
      onUseLocal={localAvailable ? handleRecoveryUseLocal : undefined}
      onUseRemote={onChooseRemote}
      onUpdateServer={updatableHostId ? () => void handleUpdateServer(updatableHostId) : undefined}
      serverUpdate={serverUpdate}
    />
  );
}
