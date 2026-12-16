import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { ContextMenuItem, ContextMenuSeparator } from '@/components/ui/context-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useI18n } from '@/lib/i18n';
import { resolveGlobalSessionDirectory, useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore, type ContextPanelMode } from '@/stores/useUIStore';
import { guardGuestPageLeave } from '@/lib/guests/page-dirty';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { getSessionIDFromDedupeKey } from './contextPanelSessionTitles';

type ContextPanelChatTabRef = {
  id: string;
  mode: ContextPanelMode;
  dedupeKey?: string;
  targetDirectory?: string | null;
};

const openContextPanelChatInMain = (
  tab: ContextPanelChatTabRef,
  directoryKey: string | null,
  effectiveDirectory: string | null | undefined,
): void => {
  if (tab.mode !== 'chat') return;
  const sessionID = getSessionIDFromDedupeKey(tab.dedupeKey);
  if (!sessionID) return;
  guardGuestPageLeave(() => {
    const known = useGlobalSessionsStore.getState().entityById.get(sessionID);
    const targetDirectory = tab.targetDirectory || (known ? resolveGlobalSessionDirectory(known) : null) || effectiveDirectory || null;
    let settled = false;
    const finish = () => {
      if (settled) return;
      settled = true;
      unsubscribe();
      useUIStore.getState().closeMainSurfaces();
      if (directoryKey) useUIStore.getState().closeContextPanelTab(directoryKey, tab.id);
    };
    const unsubscribe = useSessionUIStore.subscribe((state, prev) => {
      if (state.currentSessionId === sessionID) {
        finish();
      } else if (state.currentSessionId !== prev.currentSessionId) {
        settled = true;
        unsubscribe();
      }
    });
    void Promise.resolve(useSessionUIStore.getState().setCurrentSession(sessionID, targetDirectory)).then(() => {
      if (!settled && useSessionUIStore.getState().currentSessionId === sessionID) {
        finish();
      }
    }, () => {
      settled = true;
      unsubscribe();
    });
  });
};

export const ContextPanelOpenChatButton: React.FC<{
  tab: ContextPanelChatTabRef | null | undefined;
  directoryKey: string | null;
  effectiveDirectory: string | null | undefined;
  hidden?: boolean;
}> = ({ tab, directoryKey, effectiveDirectory, hidden }) => {
  const { t } = useI18n();
  if (hidden || !tab || tab.mode !== 'chat' || !getSessionIDFromDedupeKey(tab.dedupeKey)) return null;
  const label = t('contextPanel.tab.menu.openInMainChat');
  return (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          onClick={() => openContextPanelChatInMain(tab, directoryKey, effectiveDirectory)}
          className="h-7 w-7 p-0"
          aria-label={label}
        >
          <Icon name="chat-forward" className="h-3.5 w-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>{label}</TooltipContent>
    </Tooltip>
  );
};

export const ContextPanelOpenChatMenuItem: React.FC<{
  tab: ContextPanelChatTabRef | undefined;
  directoryKey: string | null;
  effectiveDirectory: string | null | undefined;
  hidden?: boolean;
}> = ({ tab, directoryKey, effectiveDirectory, hidden }) => {
  const { t } = useI18n();
  if (hidden || !tab || tab.mode !== 'chat' || !getSessionIDFromDedupeKey(tab.dedupeKey)) return null;
  return (
    <>
      <ContextMenuItem onClick={() => openContextPanelChatInMain(tab, directoryKey, effectiveDirectory)}>
        <Icon name="chat-forward" className="me-2 size-4" />
        {t('contextPanel.tab.menu.openInMainChat')}
      </ContextMenuItem>
      <ContextMenuSeparator />
    </>
  );
};
