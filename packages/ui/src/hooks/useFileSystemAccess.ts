import { useCallback, useEffect, useState } from 'react';
import {
  canRequestNativeDirectoryAccess,
  isDesktopShell,
  requestDirectoryAccess,
} from '@/lib/desktop';

export const useFileSystemAccess = () => {
  const [isDesktop, setIsDesktop] = useState(false);
  const [canRequestAccess, setCanRequestAccess] = useState(false);

  useEffect(() => {
    setIsDesktop(isDesktopShell());
    setCanRequestAccess(canRequestNativeDirectoryAccess());
  }, []);

  const requestAccess = useCallback(async (directoryPath: string): Promise<{ success: boolean; path?: string; projectId?: string; error?: string }> => {
    if (!isDesktop) {
      return { success: true, path: directoryPath };
    }

    return await requestDirectoryAccess(directoryPath);
  }, [isDesktop]);

  return {
    isDesktop,
    canRequestAccess,
    requestAccess,
  };
};
