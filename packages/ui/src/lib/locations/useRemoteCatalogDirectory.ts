import React from 'react';

import { selectCatalogLoadedForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { traitsOf } from './traits';

export const useRemoteCatalogDirectory = (directory: string | null | undefined): string | undefined => {
  const remoteDirectory = directory && traitsOf(directory).ownServer ? directory : undefined;
  const loaded = useConfigStore((state) => remoteDirectory !== undefined && selectCatalogLoadedForDirectory(state, 'models', remoteDirectory));
  const loadProviders = useConfigStore((state) => state.loadProviders);
  React.useEffect(() => {
    if (remoteDirectory && !loaded) void loadProviders({ directory: remoteDirectory, source: 'remoteModelPicker' });
  }, [loaded, loadProviders, remoteDirectory]);
  return loaded ? remoteDirectory : undefined;
};
