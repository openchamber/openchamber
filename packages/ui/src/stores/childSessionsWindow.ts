import type { Session } from '@/lib/opencode/model';
import { opencodeClient } from '@/lib/opencode/client';
import { captureRuntimeInstance, getRuntimeKey } from '@/lib/runtime-switch';
import { isWindowedChildSession } from '@/lib/windowedChildSession';

type WindowDecision = { runtimeKey: string; windowed: boolean };

let decision: WindowDecision | null = null;
const decisionListeners = new Set<() => void>();

export const subscribeChildSessionsWindowDecision = (listener: () => void): (() => void) => {
  decisionListeners.add(listener);
  return () => { decisionListeners.delete(listener); };
};

export const areChildSessionsWindowed = (): boolean => decision !== null && decision.runtimeKey === getRuntimeKey() && decision.windowed;

export const isChildSessionsWindowDecided = (): boolean => decision !== null && decision.runtimeKey === getRuntimeKey();

export const isHeldWindowChild = (session: Session): boolean => areChildSessionsWindowed() && isWindowedChildSession(session);

export const learnChildSessionsWindow = async (): Promise<boolean> => {
  const runtimeKey = getRuntimeKey();
  if (decision?.runtimeKey === runtimeKey) return decision.windowed;
  const isCurrent = captureRuntimeInstance();
  const supported = await opencodeClient.supportsSessionWindow();
  if (!isCurrent()) return false;
  if (decision?.runtimeKey !== runtimeKey) {
    decision = { runtimeKey, windowed: supported };
    for (const listener of decisionListeners) listener();
  }
  return decision.windowed;
};

const withHeldChildren = (loaded: Session[], held: readonly Session[], excludedIds: ReadonlySet<string>): Session[] => {
  const children = held.filter((session) => isWindowedChildSession(session) && !excludedIds.has(session.id));
  return children.length > 0 ? [...loaded, ...children] : loaded;
};

type LoadedSessions = { active: Session[]; archived: Session[] };

export const keepHeldChildren = (
  loaded: LoadedSessions,
  held: { activeSessions: Session[]; archivedSessions: Session[] },
  loadedSessions: readonly Session[],
  windowed: boolean,
): LoadedSessions => {
  if (!windowed) return loaded;
  const loadedIds = new Set(loadedSessions.map((session) => session.id));
  return { active: withHeldChildren(loaded.active, held.activeSessions, loadedIds), archived: withHeldChildren(loaded.archived, held.archivedSessions, loadedIds) };
};
