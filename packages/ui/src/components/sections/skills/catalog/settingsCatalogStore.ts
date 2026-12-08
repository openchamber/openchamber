import { createContext, useContext, useMemo } from 'react';
import { useStore } from 'zustand';
import { SettingsDirectoryContext } from '@/hooks/useSettingsDirectory';
import { captureSettingsDirectory } from '@/lib/settings/machine-target';
import { createSkillsCatalogStore, useSkillsCatalogStore } from '@/stores/useSkillsCatalogStore';

export const CatalogStoreContext: React.Context<typeof useSkillsCatalogStore> = createContext(useSkillsCatalogStore);
export function useCatalogPageStore(): typeof useSkillsCatalogStore {
  const directory = useContext(SettingsDirectoryContext);
  return useMemo(() => {
    if (directory === undefined) return useSkillsCatalogStore;
    return createSkillsCatalogStore(captureSettingsDirectory('library', directory), true);
  }, [directory]);
}
export function useCatalogStore<T>(select: Parameters<typeof useSkillsCatalogStore<T>>[0]) {
  return useStore(useContext(CatalogStoreContext), select);
}
