import type React from 'react';

import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { ContextPanelTab } from '@/stores/ui/types';
import { useUIStore } from '@/stores/useUIStore';

export function ContextPagesHeader({ tab, directoryKey, children }: { tab: ContextPanelTab | null; directoryKey: string | null; children: React.ReactNode }) {
  const { t } = useI18n();
  if (tab?.mode !== 'pages') return children;
  const listLabel = t('contextPanel.mode.pages');
  const pageTitle = tab.targetPath ? tab.label?.trim() || t('chat.sharedPage.untitled') : null;
  return (
    <div className="@container/pages-header flex min-w-0 flex-1 items-stretch">
      <div className="hidden min-w-0 flex-1 items-stretch @[24rem]/pages-header:flex">{children}</div>
      <div className="flex min-w-0 flex-1 items-center gap-1 ps-1.5 @[24rem]/pages-header:hidden">
        {pageTitle !== null ? (
          <Button
            type="button"
            variant="ghost"
            size="sm"
            className="size-7 shrink-0 p-0 pointer-coarse:size-9"
            aria-label={t('contextPanel.actions.backToPanel', { panel: listLabel })}
            onClick={() => { if (directoryKey) useUIStore.getState().openContextPanelTab(directoryKey, { mode: 'pages' }); }}
          >
            <Icon name="arrow-left" className="size-4" />
          </Button>
        ) : <Icon name="pages" className="ms-1.5 size-4 shrink-0 text-muted-foreground" />}
        <span dir={pageTitle !== null ? 'auto' : undefined} className="min-w-0 truncate typography-ui-label text-foreground oc-ui-start-align" title={pageTitle ?? listLabel}>
          {pageTitle ?? listLabel}
        </span>
      </div>
    </div>
  );
}
