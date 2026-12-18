import React from 'react';
import { toast } from '@/components/ui';
import { useRuntimeAPIs } from '@/hooks/useRuntimeAPIs';
import { useI18n, type I18nKey } from '@/lib/i18n';
import { isBrowserClientRuntime, isDesktopLocalOriginActive, isDesktopShell } from '@/lib/desktop';
import { isDesktopSshRuntimeActive } from '@/lib/desktopSsh';
import { traitsOf } from '@/lib/locations/traits';
import { getRevealLabelKey } from '@/lib/utils';
import { useProjectFileManager } from './useProjectFileManager';

const filesOnThisComputer = (directory: string): boolean => {
  if (traitsOf(directory).foreignDisk) return false;
  if (!isDesktopShell()) return true;
  return isDesktopLocalOriginActive() && !isDesktopSshRuntimeActive();
};

export function useFileReveal(directory: string) {
  const { files, runtime } = useRuntimeAPIs();
  const { t } = useI18n();
  const fileManager = useProjectFileManager(files.getFileManager);
  const canReveal = Boolean(files.revealPath)
    && !isBrowserClientRuntime(runtime.platform)
    && filesOnThisComputer(directory)
    && (!files.getFileManager || Boolean(fileManager));
  const revealLabelKey: I18nKey = fileManager === 'finder' ? 'common.revealPath.finder'
    : fileManager === 'explorer' ? 'sessions.sidebar.project.actions.showInExplorer'
    : fileManager === 'other' ? 'sessions.sidebar.project.actions.showInFileManager'
    : getRevealLabelKey();
  const handleRevealPath = React.useCallback((path: string) => {
    void files.revealPath?.(path).catch(() => {
      toast.error(t('sidebarFilesTree.toast.revealFailed'));
    });
  }, [files, t]);
  return { canReveal, revealLabelKey, handleRevealPath };
}
