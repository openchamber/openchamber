import React from 'react';
import {
  fetchOpenCodeUpgradeStatus,
  fetchOpenCodeVersion,
  runOpenCodeUpgrade,
  type OpenCodeUpgradeStatus,
} from '@/components/update/openCodeUpgrade';
import { refreshShown } from '@/lib/keepShown';

type OpenCodeUpgradePhase =
  | { kind: 'idle' }
  | { kind: 'upgrading' }
  | { kind: 'installed'; version: string | null }
  | { kind: 'failed'; error: string };

export function useOpenCodeUpgrade(failedFallback: string) {
  const [status, setStatus] = React.useState<OpenCodeUpgradeStatus | null>(null);
  const [currentVersion, setCurrentVersion] = React.useState<string | null | undefined>(undefined);
  const latestVersionRead = React.useRef(0);
  const [phase, setPhase] = React.useState<OpenCodeUpgradePhase>({ kind: 'idle' });

  const readCurrentVersion = React.useCallback(async () => {
    const read = ++latestVersionRead.current;
    const isCurrent = () => read === latestVersionRead.current;
    setCurrentVersion((shown) => shown ?? undefined);
    try {
      const version = await refreshShown(fetchOpenCodeVersion, isCurrent);
      if (isCurrent()) setCurrentVersion(version);
    } catch {
      if (isCurrent()) setCurrentVersion((shown) => shown ?? null);
    }
  }, []);

  const refresh = React.useCallback(async (): Promise<OpenCodeUpgradeStatus | null> => {
    void readCurrentVersion();
    try {
      const next = await fetchOpenCodeUpgradeStatus();
      setStatus(next);
      if (next.currentVersion) setCurrentVersion(next.currentVersion);
      return next;
    } catch {
      return null;
    }
  }, [readCurrentVersion]);

  React.useEffect(() => {
    void refresh();
    return () => { latestVersionRead.current += 1; };
  }, [refresh]);

  const upgrade = React.useCallback(async () => {
    setPhase({ kind: 'upgrading' });
    try {
      const version = await runOpenCodeUpgrade(failedFallback);
      setPhase({ kind: 'installed', version });
    } catch (error) {
      setPhase({ kind: 'failed', error: error instanceof Error ? error.message : failedFallback });
    }
  }, [failedFallback]);

  const reloadAfterUpgrade = React.useCallback(async (reload: () => Promise<void>) => {
    await reload().catch(() => undefined);
    const next = await refresh();
    if (!next?.currentVersion) return;
    setPhase((current) => {
      if (current.kind !== 'installed') return current;
      if (current.version && current.version.replace(/^v/, '') !== next.currentVersion) return current;
      return { kind: 'idle' };
    });
  }, [refresh]);

  return { currentVersion, status, phase, refresh, upgrade, reloadAfterUpgrade };
}
