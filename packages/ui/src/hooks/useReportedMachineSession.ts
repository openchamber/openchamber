import { useEffect } from 'react';
import { nodeIdOfLocation, upstreamRootDirectory } from '@/lib/locations/location';
import { opencodeClient } from '@/lib/opencode/client';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

export function useReportedMachineSession(id: string, machineId: string | undefined, load: boolean) {
  const cached = useGlobalSessionsStore((state) => {
    const session = state.entityById.get(id);
    return machineId && session && nodeIdOfLocation(resolveGlobalSessionDirectory(session)) === machineId ? session : null;
  });
  useEffect(() => {
    if (!load || cached || !machineId) return;
    const root = upstreamRootDirectory(`node:${machineId}`);
    if (!root) return;
    const isCurrent = captureRuntimeInstance();
    let active = true;
    void opencodeClient.getSession(id, root).then((session) => {
      const store = useGlobalSessionsStore.getState();
      if (active && isCurrent() && session?.id === id && nodeIdOfLocation(resolveGlobalSessionDirectory(session)) === machineId
        && !store.entityById.has(id)) store.upsertSession(session);
    }).catch(() => undefined);
    return () => { active = false; };
  }, [cached, machineId, load, id]);
  return cached;
}
