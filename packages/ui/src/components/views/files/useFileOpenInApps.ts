import React from 'react';
import { toast } from '@/components/ui';
import { openDesktopFileInApp, openDesktopPath } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { useOpenInAppsStore } from '@/stores/useOpenInAppsStore';
import { getParentDirectoryPath } from './view/fileViewPaths';



export function useFileOpenInApps() {
  const { t } = useI18n();
  const openInApps = useOpenInAppsStore((state) => state.availableApps);
  const openInCacheStale = useOpenInAppsStore((state) => state.isCacheStale);
  const initializeOpenInApps = useOpenInAppsStore((state) => state.initialize);
  const loadOpenInApps = useOpenInAppsStore((state) => state.loadInstalledApps);

  React.useEffect(() => {
    initializeOpenInApps();
  }, [initializeOpenInApps]);

  const openInDefaultApp = React.useCallback((path: string) => {
    void openDesktopPath(path).then((opened) => {
      if (!opened) toast.error(t('sidebarFilesTree.toast.operationFailed'));
    });
  }, [t]);

  const openInApp = React.useCallback(async (app: { id: string; appName: string }, path: string) => {
    if (!path) return;
    if (await openDesktopFileInApp(path, app.id, app.appName)) return;
    if (await openDesktopPath(path, app.appName)) return;
    const parentDirectory = getParentDirectoryPath(path);
    if (parentDirectory && await openDesktopPath(parentDirectory, app.appName)) return;
    toast.error(t('filesView.toast.openInAppFailed', { app: app.appName }));
  }, [t]);

  return { openInApps, openInCacheStale, loadOpenInApps, openInDefaultApp, openInApp };
}
