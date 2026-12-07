import { createContext, useContext, useMemo } from 'react';
import { useStore } from 'zustand';
import { SettingsDirectoryContext } from '@/hooks/useSettingsDirectory';
import { captureSettingsDirectory } from '@/lib/settings/machine-target';
import { createPluginsStore, getPluginsConfigDirectory, usePluginsStore } from '@/stores/usePluginsStore';

type PluginPageStore = { store: typeof usePluginsStore; directory: () => string | null };
const ambient: PluginPageStore = { store: usePluginsStore, directory: getPluginsConfigDirectory };
export const PluginStoreContext = createContext(ambient);

export function usePluginPageStore(): PluginPageStore {
  const directory = useContext(SettingsDirectoryContext);
  return useMemo(() => {
    if (directory === undefined) return ambient;
    const destination = captureSettingsDirectory(directory);
    return { store: createPluginsStore(destination, true), directory: destination };
  }, [directory]);
}

export function usePluginStore<T>(selector: Parameters<typeof usePluginsStore<T>>[0]) {
  return useStore(useContext(PluginStoreContext).store, selector);
}
