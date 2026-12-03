import React from 'react';
import { useShallow } from 'zustand/react/shallow';

import { closeFilesKeepingDrafts, fileDraftKey, useFileDraftsStore } from '@/lib/fileDrafts';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import type { ContextPanelTab } from '@/stores/ui/types';

export const useContextFileTabDrafts = (directoryKey: string, tabs: readonly ContextPanelTab[]) => {
  const { t } = useI18n();
  const closeContextPanelTabs = useUIStore((state) => state.closeContextPanelTabs);
  const draftKeys = useFileDraftsStore(useShallow((state) => Object.keys(state.drafts)));

  const closeTabsKeepingDrafts = React.useCallback((tabIds: string[]) => {
    if (!directoryKey) return;
    const filePaths = tabs.flatMap((tab) => (tab.mode === 'file' && tab.targetPath && tabIds.includes(tab.id) ? [tab.targetPath] : []));
    closeFilesKeepingDrafts(filePaths, () => closeContextPanelTabs(directoryKey, tabIds));
  }, [closeContextPanelTabs, directoryKey, tabs]);

  const unsavedMark = React.useMemo(() => {
    const unsavedKeys = new Set(draftKeys);
    return (tab: ContextPanelTab): React.ReactNode => (
      tab.mode === 'file' && tab.targetPath && unsavedKeys.has(fileDraftKey(tab.targetPath))
        ? <span role="img" aria-label={t('filesView.unsaved.title')} className="me-1 size-1.5 shrink-0 rounded-full bg-current" />
        : undefined
    );
  }, [draftKeys, t]);

  return { closeTabsKeepingDrafts, unsavedMark };
};
