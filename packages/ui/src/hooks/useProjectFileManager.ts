import React from 'react';
import type { FileManager, FilesAPI } from '@/lib/api/files-api';
import { subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';

export function useProjectFileManager(getFileManager: FilesAPI['getFileManager']): FileManager | null {
  const [fileManager, setFileManager] = React.useState<FileManager | null>(null);

  React.useEffect(() => {
    if (!getFileManager) return;
    let query: AbortController | undefined;
    const refresh = () => {
      query?.abort();
      query = new AbortController();
      const { signal } = query;
      setFileManager(null);
      void getFileManager(signal).then((manager) => {
        if (!signal.aborted) setFileManager(manager);
      }).catch(() => {});
    };
    refresh();
    const unsubscribe = subscribeRuntimeEndpointChanged(refresh);
    return () => {
      unsubscribe();
      query?.abort();
    };
  }, [getFileManager]);

  return fileManager;
}
