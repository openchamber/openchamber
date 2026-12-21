import { createContext, useContext, useEffect, useMemo } from 'react';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useStore } from 'zustand';
import { SettingsDirectoryContext } from '@/hooks/useSettingsDirectory';
import { captureSettingsDirectory } from '@/lib/settings/machine-target';
import { createPluginsStore, getPluginsConfigDirectory, usePluginsStore } from '@/stores/usePluginsStore';

type PluginPageStore = { store: typeof usePluginsStore; directory: () => string | null };
const ambient: PluginPageStore = { store: usePluginsStore, directory: getPluginsConfigDirectory };
export const PluginStoreContext = createContext(ambient);

export function usePluginPageStore(): PluginPageStore {
  const directory = useContext(SettingsDirectoryContext);
  const page = useMemo(() => {
    if (directory === undefined) return ambient;
    const destination = captureSettingsDirectory('opencode', directory);
    return { store: createPluginsStore(destination, true), directory: destination };
  }, [directory]);
  useProjectsStore((state) => state.activeProjectId);
  const configDirectory = page.directory();
  useEffect(() => { void page.store.getState().loadPlugins(); }, [page, configDirectory]);
  return page;
}

export function usePluginStore<T>(selector: Parameters<typeof usePluginsStore<T>>[0]) {
  return useStore(useContext(PluginStoreContext).store, selector);
}
