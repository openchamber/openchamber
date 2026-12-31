import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { getSessionWorkstreamId, resolveWorkstreamId } from '@/lib/workstreams';

export const useGuestWorkstreamId = (sessionId: string | null): string | null => {
  const session = useGlobalSessionsStore((state) => (sessionId ? state.entityById.get(sessionId) ?? null : null));
  const workstreams = useSessionDisplayStore((state) => state.workstreams);
  return resolveWorkstreamId(workstreams, getSessionWorkstreamId(session));
};
