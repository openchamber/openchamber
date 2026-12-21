import * as React from 'react';
import { afterDelay } from '@/lib/timing/afterDelay';
import { isCatalogLoadInFlight } from '@/stores/config/catalogRequests';
import { toConfigDirectoryKey } from '@/stores/config/directories';
import { selectCatalogLoadedForDirectory, useConfigStore } from '@/stores/useConfigStore';

const LONGEST_AUTOMATIC_RETRY_PAUSE_MS = 3_500;

export function useCatalogLoadFailure(directory: string | undefined) {
  const key = directory === undefined ? undefined : toConfigDirectoryKey(directory);
  const snapshot = useConfigStore((state) => (key === undefined ? undefined : state.directoryScoped[key]));
  const retried = useConfigStore((state) => key === state.activeDirectoryKey);
  const modelsLoaded = useConfigStore((state) => key !== undefined && selectCatalogLoadedForDirectory(state, 'models', key));
  const agentsLoaded = useConfigStore((state) => key !== undefined && selectCatalogLoadedForDirectory(state, 'agents', key));
  const [idle, setIdle] = React.useState<{ key: string; snapshot: typeof snapshot; models: boolean; agents: boolean } | null>(null);

  React.useEffect(() => {
    if (key === undefined) return;
    const { loadProviders, loadAgents } = useConfigStore.getState();
    void loadProviders({ directory: key, source: 'scheduledTaskEditor' });
    void loadAgents({ directory: key, source: 'scheduledTaskEditor' });
    return () => setIdle(null);
  }, [key]);

  React.useEffect(() => {
    if (key === undefined || (modelsLoaded && agentsLoaded)) return;
    return afterDelay(retried ? LONGEST_AUTOMATIC_RETRY_PAUSE_MS : 0, () => {
      const models = !isCatalogLoadInFlight('models', key);
      const agents = !isCatalogLoadInFlight('agents', key);
      if (retried && !(models && agents)) return;
      setIdle({ key, snapshot, models, agents });
    });
  }, [key, snapshot, retried, modelsLoaded, agentsLoaded]);

  const current = idle?.key === key && (!retried || idle?.snapshot === snapshot) ? idle : null;
  return {
    modelsFailed: !modelsLoaded && current?.models === true,
    agentsFailed: !agentsLoaded && current?.agents === true,
  };
}
