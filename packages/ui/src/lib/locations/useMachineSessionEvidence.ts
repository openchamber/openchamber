import React from 'react';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

const NONE: readonly Session[] = [];

export const useMachineSessionEvidence = (enabled: boolean): readonly Session[] => {
  const active = useGlobalSessionsStore((state) => (enabled ? state.activeSessions : NONE));
  const archived = useGlobalSessionsStore((state) => (enabled ? state.archivedSessions : NONE));
  return React.useMemo(() => (archived.length === 0 ? active : [...active, ...archived]), [active, archived]);
};
