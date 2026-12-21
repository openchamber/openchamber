import * as React from 'react';

import { selectPermissionModesLock, usePermissionHookStore, type PermissionModesLock } from '@/stores/usePermissionHookStore';

export const usePermissionModesLock = (directory: string | null): PermissionModesLock | null => {
  const lock = usePermissionHookStore(selectPermissionModesLock(directory));
  React.useEffect(() => {
    if (!directory) return;
    const refresh = () => { void usePermissionHookStore.getState().refresh(directory); };
    refresh();
    window.addEventListener('focus', refresh);
    return () => window.removeEventListener('focus', refresh);
  }, [directory]);
  return lock;
};
