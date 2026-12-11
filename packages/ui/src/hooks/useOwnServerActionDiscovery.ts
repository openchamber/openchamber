import React from 'react';

import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { traitsOf } from '@/lib/locations/traits';
import { observeTerminalSessions } from '@/lib/terminalSessionObserver';
import { isActiveProjectActionTab, useTerminalStore } from '@/stores/useTerminalStore';

type TerminalSessions = ReturnType<typeof useTerminalStore.getState>['sessions'];

const ownServerActionDirectoriesKey = (sessions: TerminalSessions): string => (
  [...sessions].filter(([directory, entry]) => traitsOf(directory).ownServer && entry.tabs.some(isActiveProjectActionTab)).map(([directory]) => directory).join('\0')
);

export const useOwnServerActionDiscovery = (): void => {
  const { terminal } = useRuntimeAPIs();
  const sessions = useTerminalStore((state) => state.sessions);
  const directoriesKey = React.useMemo(() => ownServerActionDirectoriesKey(sessions), [sessions]);

  React.useEffect(() => {
    if (!directoriesKey) return;
    const { captureStartedActionMutationRevisions, reconcileServerSessions } = useTerminalStore.getState();
    const stops = directoriesKey.split('\0').map((directory) => observeTerminalSessions(terminal, directory, captureStartedActionMutationRevisions, (result) => {
      reconcileServerSessions(directory, result.sessions, { startedActionMutationRevisions: result.startedActionMutationRevisions });
    }));
    return () => { for (const stop of stops) stop(); };
  }, [terminal, directoriesKey]);
};
