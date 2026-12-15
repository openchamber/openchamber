import { useEffect } from 'react';
import { nodeIdOfLocation, routesToUpstream, upstreamRootDirectory } from '@/lib/locations/location';
import { opencodeClient } from '@/lib/opencode/client';
import { captureRuntimeInstance } from '@/lib/runtime-switch';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { stripSessionListDetails } from '@/sync/sanitize';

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
    const revision = useGlobalSessionsStore.getState().mutationRevision;
    let active = true;
    void opencodeClient.getSession(id, root).then((session) => {
      const store = useGlobalSessionsStore.getState();
      if (!active || !isCurrent() || session?.id !== id || store.entityById.has(id)) return;
      if ((store.mutationRevisionBySessionId.get(id) ?? 0) > revision) return;
      const directory = resolveGlobalSessionDirectory(session);
      if (directory && routesToUpstream(directory, `node:${machineId}`)) store.upsertSession(stripSessionListDetails(session));
    }).catch(() => undefined);
    return () => { active = false; };
  }, [cached, machineId, load, id]);
  return cached;
}
