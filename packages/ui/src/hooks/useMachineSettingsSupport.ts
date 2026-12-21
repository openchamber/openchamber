import { createContext, useEffect, useState, useSyncExternalStore } from 'react';
import { z } from 'zod';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { fetchDisabledProviderState } from '@/lib/disabledProviders';
import { afterDelay } from '@/lib/timing/afterDelay';
import { everyDelay } from '@/lib/timing/everyDelay';
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

const capability = z.object({ machineSettings: z.literal(1), enterpriseMode: z.boolean().optional() });
export const MachineCredentialLock = createContext<string | null>(null);
type Support = { status: 'supported' | 'unsupported' | 'forbidden' | 'failed'; enterpriseMode?: boolean };

async function readSupport(machine: string, signal: AbortSignal): Promise<Support> {
  const directory = `/nodes/${machine}@settings`;
  const response = await runtimeFetch('/api/openchamber/settings/capability', { directory, signal });
  if (response.status === 404) return { status: 'unsupported' };
  if (response.status === 401 || response.status === 403) return { status: 'forbidden' };
  if (!response.ok) return { status: 'failed' };
  const result = capability.safeParse(await response.json().catch(() => null));
  if (!result.success) return { status: 'unsupported' };
  const enterpriseMode = result.data.enterpriseMode ?? (await fetchDisabledProviderState(directory, signal))?.enterpriseMode;
  return typeof enterpriseMode === 'boolean' ? { status: 'supported', enterpriseMode } : { status: 'unsupported' };
}

export function useMachineSettingsSupport(machine: string | null, available: boolean) {
  const runtime = useSyncExternalStore(subscribeRuntimeEndpointChanged, getRuntimeKey, getRuntimeKey);
  const [support, setSupport] = useState<(Support & { machine: string; runtime: string }) | null>(null);
  const [revision, setRevision] = useState(0);
  useEffect(() => {
    if (!machine || !available) return;
    let active: AbortController | null = null;
    let cancelDeadline: (() => void) | undefined;
    const current = captureRuntimeInstance();
    const refresh = () => {
      if (document.hidden || active || !current()) return;
      const abort = new AbortController();
      active = abort;
      const finish = (result: Support) => {
        if (active !== abort) return;
        cancelDeadline?.();
        active = null;
        if (!current()) return;
        setSupport((previous) => {
          if (previous?.machine === machine && previous.runtime === runtime) {
            if (previous.status === result.status && previous.enterpriseMode === result.enterpriseMode) return previous;
            if (previous.status === 'supported' && result.status === 'failed') return previous;
          }
          return { runtime, machine, ...result };
        });
      };
      const expire = () => {
        if (abort.signal.aborted) return;
        finish({ status: 'failed' });
        abort.abort();
      };
      cancelDeadline = afterDelay(10_000, expire);
      void readSupport(machine, abort.signal).then(finish, () => finish({ status: 'failed' }));
    };
    refresh();
    const stopRefresh = everyDelay(30_000, refresh);
    window.addEventListener('focus', refresh);
    document.addEventListener('visibilitychange', refresh);
    return () => {
      active?.abort();
      active = null;
      cancelDeadline?.();
      stopRefresh();
      window.removeEventListener('focus', refresh);
      document.removeEventListener('visibilitychange', refresh);
    };
  }, [machine, available, revision, runtime]);
  return { support: support?.runtime === runtime ? support : null, retry: () => { setSupport(null); setRevision((value) => value + 1); } };
}
