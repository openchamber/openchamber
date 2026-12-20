import React from 'react';

import { openDeepLinkUrl } from '@/apps/deepLinkNavigation';
import { useReceivedPagesStore } from '@/components/chat/sharePages/received/receivedPagesStore';
import { toast } from '@/components/ui';
import { resolveEffectiveDirectory } from '@/hooks/useEffectiveDirectory';
import { useI18n } from '@/lib/i18n';
import type { ReceivedPageItem } from '@/lib/received-pages/api';
import { isMobileSurfaceRuntime } from '@/lib/runtimeSurface';
import { useUIStore } from '@/stores/useUIStore';

import { useSharedPagesFeeds } from './useSharedPagesFeeds';

const openPage = (page: ReceivedPageItem, title: string) => {
  if (isMobileSurfaceRuntime()) {
    openDeepLinkUrl('openchamber://pages');
    return;
  }
  const directory = resolveEffectiveDirectory();
  if (!directory) return;
  useUIStore.getState().openContextPanelTab(directory, { mode: 'pages', targetPath: page.receivedId, dedupeKey: page.receivedId, label: title });
};

export const newAccountPages = (previous: readonly ReceivedPageItem[] | null, next: readonly ReceivedPageItem[] | null): ReceivedPageItem[] => {
  if (previous === null || next === null) return [];
  const known = new Set(previous.map((page) => page.receivedId));
  return next.filter((page) => page.via === 'account' && !known.has(page.receivedId));
};

export const useAccountPageNotices = (enabled: boolean): void => {
  const { t } = useI18n();
  const tRef = React.useRef(t);
  tRef.current = t;
  useSharedPagesFeeds();

  React.useEffect(() => {
    if (!enabled) return undefined;
    return useReceivedPagesStore.subscribe((state, previous) => {
      for (const page of newAccountPages(previous.pages, state.pages)) {
        const title = page.title || tRef.current('chat.sharedPage.untitled');
        toast.info(tRef.current('chat.sharedPage.notice.title'), {
          id: `account-page-${page.receivedId}`,
          description: tRef.current('chat.sharedPage.notice.body', { label: page.sender?.label ?? title }),
          action: { label: tRef.current('chat.sharedPage.notice.open'), onClick: () => openPage(page, title) },
        });
      }
    });
  }, [enabled]);
};
