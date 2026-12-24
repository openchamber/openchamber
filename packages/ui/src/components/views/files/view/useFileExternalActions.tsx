import React from 'react';
import { toast } from '@/components/ui';
import { useFileReveal } from '@/hooks/useFileReveal';
import { openDesktopFileInApp, openDesktopPath } from '@/lib/desktop';
import { useOpenInAppsStore } from '@/stores/useOpenInAppsStore';
import { useI18n } from '@/lib/i18n';
import { getParentDirectoryPath } from './fileViewPaths';
import { type useFileScope } from './useFileScope';
import { type useFileTabs } from './useFileTabs';
import { traitsOf } from '@/lib/locations/traits';

export function useFileExternalActions({ scope, tabs, t }: {
  scope: Pick<ReturnType<typeof useFileScope>, 'root'>;
  tabs: Pick<ReturnType<typeof useFileTabs>, 'selectedFile'>;
  t: ReturnType<typeof useI18n>['t'];
}) {
  const { root } = scope;
  const { selectedFile } = tabs;
  const onThisComputer = !traitsOf(root).foreignDisk;
  const { canReveal, revealLabelKey, handleRevealPath } = useFileReveal(root);
  const openInApps = useOpenInAppsStore((state) => state.availableApps);
  const openInCacheStale = useOpenInAppsStore((state) => state.isCacheStale);
  const initializeOpenInApps = useOpenInAppsStore((state) => state.initialize);
  const loadOpenInApps = useOpenInAppsStore((state) => state.loadInstalledApps);

  React.useEffect(() => {
    initializeOpenInApps();
  }, [initializeOpenInApps]);

  const handleOpenInApp = React.useCallback(async (app: { id: string; appName: string }) => {
    if (!selectedFile?.path) {
      return;
    }

    const openedInApp = await openDesktopFileInApp(selectedFile.path, app.id, app.appName);
    if (openedInApp) {
      return;
    }

    const openedFile = await openDesktopPath(selectedFile.path, app.appName);
    if (openedFile) {
      return;
    }

    const fileDirectory = getParentDirectoryPath(selectedFile.path) || root;
    if (fileDirectory) {
      const openedDirectory = await openDesktopPath(fileDirectory, app.appName);
      if (openedDirectory) {
        return;
      }
    }
    toast.error(t('filesView.toast.openInAppFailed', { app: app.appName }));
  }, [root, selectedFile?.path, t]);

  return { canReveal, revealLabelKey, onThisComputer, openInApps, openInCacheStale, loadOpenInApps, handleRevealPath, handleOpenInApp };
}
