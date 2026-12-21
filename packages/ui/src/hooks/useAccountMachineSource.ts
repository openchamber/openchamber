import React from 'react';

import { connectAccountMachine, listAccountMachines, type AccountMachine } from '@/lib/locations/machine-work-api';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { everyDelay } from '@/lib/timing/everyDelay';

const POLL_MS = 10_000;

export function useAccountMachineSource(enabled: boolean) {
  const [machines, setMachines] = React.useState<AccountMachine[]>([]);
  const [connecting, setConnecting] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (!enabled) {
      setMachines([]);
      return;
    }
    const controller = new AbortController();
    const isCurrentRuntime = captureRuntimeInstance();
    const load = () => {
      void listAccountMachines(controller.signal).then((next) => {
        if (isCurrentRuntime()) setMachines(next);
      }, () => undefined);
    };
    load();
    const stop = everyDelay(POLL_MS, load);
    return () => {
      controller.abort();
      stop();
    };
  }, [enabled]);

  const connect = React.useCallback(async (serverId: string) => {
    const isCurrentRuntime = captureRuntimeInstance();
    setConnecting(serverId);
    try {
      const next = await connectAccountMachine(serverId);
      if (isCurrentRuntime()) setMachines(next);
    } catch {
      return;
    } finally {
      setConnecting(null);
    }
  }, []);

  return { machines, connecting, connect };
}
