import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

const NONE: readonly Session[] = [];

let shared: { active: readonly Session[]; archived: readonly Session[]; evidence: readonly Session[] } | null = null;

export const machineSessionEvidenceOf = (active: readonly Session[], archived: readonly Session[]): readonly Session[] => {
  if (archived.length === 0) return active;
  if (shared?.active !== active || shared.archived !== archived) shared = { active, archived, evidence: [...active, ...archived] };
  return shared.evidence;
};

export const useMachineSessionEvidence = (enabled: boolean): readonly Session[] => {
  const active = useGlobalSessionsStore((state) => (enabled ? state.activeSessions : NONE));
  const archived = useGlobalSessionsStore((state) => (enabled ? state.archivedSessions : NONE));
  return React.useMemo(() => machineSessionEvidenceOf(active, archived), [active, archived]);
};
