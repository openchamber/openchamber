import { selectCatalogLoadedForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { fromDirectoryKey, toConfigDirectoryKey } from '@/stores/config/directories';
import { useWorktreeBootstrapFailed } from '@/hooks/useWorktreeBootstrapPending';

type ReadinessState = ReturnType<typeof useConfigStore.getState>;

const holdsCatalog = (state: ReadinessState, resource: 'models' | 'agents', directory: string | null | undefined): boolean => {
  const key = directory === undefined ? state.activeDirectoryKey : toConfigDirectoryKey(directory);
  const scoped = key === state.activeDirectoryKey ? state : state.directoryScoped[key];
  return ((resource === 'models' ? scoped?.providers : scoped?.agents)?.length ?? 0) > 0;
};

export function useOpenCodeReadiness(resource: 'models' | 'agents' = 'models', directory?: string | null, confirmedOnly = false) {
  const connectionPhase = useConfigStore((s) => s.connectionPhase);
  const lastDisconnectReason = useConfigStore((s) => s.lastDisconnectReason);
  const isLoaded = useConfigStore((s) => selectCatalogLoadedForDirectory(s, resource, directory));
  const holdsList = useConfigStore((s) => !(confirmedOnly && directory !== undefined) && holdsCatalog(s, resource, directory));
  const activeDirectory = useConfigStore((s) => fromDirectoryKey(s.activeDirectoryKey));
  const worktreeSetupFailed = useWorktreeBootstrapFailed(directory ?? activeDirectory);
  const isReady = isLoaded || holdsList;
  const isUnavailable = !isReady && (lastDisconnectReason === 'init_error' || worktreeSetupFailed);

  return {
    isReady,
    isLoaded,
    isLoading: !isReady && !isUnavailable,
    isUnavailable,
    connectionPhase,
  };
}
