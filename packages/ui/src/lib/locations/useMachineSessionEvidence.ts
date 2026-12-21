import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { normalizePath } from '@/lib/pathNormalization';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { machineProjectOfSession, type NodeMark } from './nodes-store';

const NONE: readonly Session[] = [];

let shared: { active: readonly Session[]; archived: readonly Session[]; evidence: readonly Session[] } | null = null;

export const machineSessionEvidenceOf = (active: readonly Session[], archived: readonly Session[]): readonly Session[] => {
  if (archived.length === 0) return active;
  if (shared?.active !== active || shared.archived !== archived) shared = { active, archived, evidence: [...active, ...archived] };
  return shared.evidence;
};

type SessionLists = Pick<ReturnType<typeof useGlobalSessionsStore.getState>, 'activeSessions' | 'archivedSessions' | 'entityById'>;

export const machineProjectOfPlace = (mark: NodeMark | null, sessionId: string | null, directory: string | null, lists: SessionLists) => {
  if (!mark) return null;
  const sessions = machineSessionEvidenceOf(lists.activeSessions, lists.archivedSessions);
  const root = normalizePath(directory);
  const session = sessionId ? lists.entityById.get(sessionId) : sessions.find((entry) => normalizePath(entry.directory) === root);
  return machineProjectOfSession(mark, { directory, projectID: session?.projectID }, sessions);
};

export const useMachineSessionEvidence = (enabled: boolean): readonly Session[] => {
  const active = useGlobalSessionsStore((state) => (enabled ? state.activeSessions : NONE));
  const archived = useGlobalSessionsStore((state) => (enabled ? state.archivedSessions : NONE));
  return React.useMemo(() => machineSessionEvidenceOf(active, archived), [active, archived]);
};
