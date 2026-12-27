import { routesToUpstream, upstreamKeyOf, upstreamRootDirectory, type UpstreamKey } from '@/lib/locations/location';
import { isOpencodeNotFound, OpencodeApiError, opencodeClient } from '@/lib/opencode/client';
import type { Session } from '@/lib/opencode/model';
import { isSessionPinnedInMetadata } from '@/lib/sessionPins';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { openCodeStartupSignal } from './opencode-startup-gate';
import { stripSessionListDetails } from './sanitize';
import { admitSession } from './session-admission';

type OpenSource = { machineRoot: string } | { activeDirectory: string | undefined };

const readOnceStarted = async (sessionId: string): Promise<Session> => {
  const starting = openCodeStartupSignal.isStarting();
  try {
    return await opencodeClient.getSessionUnscoped(sessionId);
  } catch (error) {
    if (!starting || isOpencodeNotFound(error)) throw error;
    await openCodeStartupSignal.waitForConnection();
    return opencodeClient.getSessionUnscoped(sessionId);
  }
};

export async function admitUnlistedSession(sessionId: string, source: OpenSource, isCurrent: () => boolean): Promise<string | null> {
  const revision = useGlobalSessionsStore.getState().mutationRevision;
  const canOpen = () => {
    const store = useGlobalSessionsStore.getState();
    return isCurrent() && (store.entityById.has(sessionId) || (store.mutationRevisionBySessionId.get(sessionId) ?? 0) <= revision);
  };

  let scope: UpstreamKey | undefined;
  let session: Session;
  if ('machineRoot' in source) {
    scope = upstreamKeyOf(source.machineRoot);
    session = await opencodeClient.getSession(sessionId, source.machineRoot);
  } else {
    try {
      session = await readOnceStarted(sessionId);
    } catch (error) {
      scope = upstreamKeyOf(source.activeDirectory);
      const root = upstreamRootDirectory(scope);
      if (!root || !(error instanceof OpencodeApiError) || error.tag !== 'SessionNotFoundError') throw error;
      if (!canOpen()) return null;
      session = await opencodeClient.getSession(sessionId, root);
    }
  }
  const directory = resolveGlobalSessionDirectory(session);
  if (!canOpen() || session.id !== sessionId || !directory || !routesToUpstream(directory, scope ?? upstreamKeyOf(directory))) return null;
  const admitted = await admitSession(sessionId, directory, true, canOpen);
  if (!admitted || !canOpen()) return null;
  const store = useGlobalSessionsStore.getState();
  if (!store.entityById.has(sessionId) && (store.hasLoaded || 'machineRoot' in source || isSessionPinnedInMetadata(session))) {
    store.upsertSession(stripSessionListDetails({ ...session, directory: admitted }));
  }
  return admitted;
}
