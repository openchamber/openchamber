import { isVSCodeRuntime } from '@/lib/desktop';
import { nodeIdOfLocation, upstreamRootDirectory } from '@/lib/locations/location';
import { useNodesStore } from '@/lib/locations/nodes-store';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { seedGlobalSessionStatusFromHost } from './host-session-status-seed';
import {
  applyExtensionWaits,
  applyExtensionWaitsSnapshot,
  extensionWaitsSnapshotSchema,
  forgetNodeWaits,
  pruneNodeWaits,
  restoreExtensionWaits,
  takeExtensionWaits,
} from './extension-waits';

const isExtensionWaitsAvailable = (): boolean => !isVSCodeRuntime();

const directoryOf = (nodeId?: string) => nodeId ? upstreamRootDirectory(`node:${nodeId}`) : null;
const isRegistered = (nodeId?: string) => !nodeId || useNodesStore.getState().nodes.has(nodeId);
const matchesSession = (sessionID: string, nodeId: string) => {
  const session = useGlobalSessionsStore.getState().entityById.get(sessionID);
  const directory = session && resolveGlobalSessionDirectory(session);
  return !directory || nodeIdOfLocation(directory) === nodeId;
};

const hydrateExtensionWaits = async (nodeId?: string): Promise<void> => {
  const isCurrent = captureRuntimeInstance();
  const response = await runtimeFetch('/api/extension-waits', { directory: directoryOf(nodeId), signal: AbortSignal.timeout(15_000) });
  if (!response.ok) throw new Error(`Extension waits failed to load (${response.status})`);
  const parsed = extensionWaitsSnapshotSchema.safeParse(await response.json());
  if (!parsed.success) throw new Error('Invalid extension waits response');
  if (!isCurrent() || !isRegistered(nodeId)) return;
  const { revision, waits } = parsed.data;
  const owned = nodeId ? waits.filter((wait) => matchesSession(wait.sessionID, nodeId)) : waits;
  applyExtensionWaitsSnapshot({ revision, waits: owned }, nodeId);
  if (owned.length > 0) void seedGlobalSessionStatusFromHost().catch(() => undefined);
};

export const subscribeExtensionWaitsSync = (runtimeKey: string): (() => void) => {
  if (!isExtensionWaitsAvailable()) return () => undefined;
  const refresh = (nodeId?: string) => void hydrateExtensionWaits(nodeId).catch(() => undefined);
  const refreshAll = () => {
    refresh();
    for (const nodeId of useNodesStore.getState().nodes.keys()) refresh(nodeId);
  };
  refreshAll();
  const unsubscribeNodes = useNodesStore.subscribe(({ nodes }, previous) => {
    if (nodes === previous.nodes || runtimeKey !== getRuntimeKey()) return;
    for (const id of previous.nodes.keys()) if (!nodes.has(id)) forgetNodeWaits(id);
    for (const id of nodes.keys()) if (!previous.nodes.has(id)) refresh(id);
  });
  const unsubscribeSessions = useGlobalSessionsStore.subscribe((state, previous) => {
    if (state.entityById !== previous.entityById && runtimeKey === getRuntimeKey()) pruneNodeWaits(matchesSession);
  });
  const unsubscribeEvents = subscribeOpenchamberEvents((event) => {
    if (runtimeKey !== getRuntimeKey()) return;
    if (event.type === 'event-stream-ready') refreshAll();
    else if (event.type === 'node-queue-stream' && isRegistered(event.nodeId)) refresh(event.nodeId);
    else if (event.type === 'openchamber:extension-waits.updated' || event.type === 'openchamber:node-extension-waits.updated') {
      const { revision, sessionID, waits, nodeId } = event.properties;
      if (!nodeId || (isRegistered(nodeId) && matchesSession(sessionID, nodeId))) applyExtensionWaits(revision, sessionID, waits, nodeId);
    }
  });
  return () => {
    unsubscribeNodes();
    unsubscribeSessions();
    unsubscribeEvents();
  };
};

export const stopExtensionWaits = async (sessionID: string, waitId?: string): Promise<void> => {
  const previous = takeExtensionWaits(sessionID, waitId);
  if (!previous) return;
  const isCurrent = captureRuntimeInstance();
  const response = await runtimeFetch(`/api/extension-waits/sessions/${encodeURIComponent(sessionID)}`, {
    method: 'DELETE',
    signal: AbortSignal.timeout(15_000),
    directory: directoryOf(previous.nodeId),
    query: waitId === undefined ? undefined : { waitId },
  }).catch(() => null);
  if (response?.ok || !isCurrent() || !isRegistered(previous.nodeId) || (waitId !== undefined && response?.status === 404)) return;
  restoreExtensionWaits(previous);
  await hydrateExtensionWaits(previous.nodeId).catch(() => undefined);
  throw new Error(`Stopping the extension waits failed (${response?.status ?? 'network'})`);
};
