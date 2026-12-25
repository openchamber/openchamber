import React from 'react';

interface SessionsBackOptions {
  isTabletLayout: boolean;
  sidebarOpen: boolean;
  sheetOpen: boolean;
  setSidebarOpen: (open: boolean) => void;
  setSheetOpen: (open: boolean) => void;
}

export const useSessionsBack = ({ isTabletLayout, sidebarOpen, sheetOpen, setSidebarOpen, setSheetOpen }: SessionsBackOptions) => {
  const [openedByBack, setOpenedByBack] = React.useState(false);
  if (openedByBack && !sheetOpen) setOpenedByBack(false);

  const closeSessionsOnBack = React.useCallback(() => {
    if (!sheetOpen || openedByBack) return false;
    setSheetOpen(false);
    return true;
  }, [openedByBack, setSheetOpen, sheetOpen]);

  const showSessionsOnBack = React.useCallback(() => {
    if (isTabletLayout) {
      if (sidebarOpen) return false;
      setSidebarOpen(true);
      return true;
    }
    if (sheetOpen) return false;
    setOpenedByBack(true);
    setSheetOpen(true);
    return true;
  }, [isTabletLayout, setSheetOpen, setSidebarOpen, sheetOpen, sidebarOpen]);

  return { closeSessionsOnBack, showSessionsOnBack };
};
