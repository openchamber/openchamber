import React from 'react';

import { ReceivedPagePanel } from '@/components/chat/sharePages/received/ReceivedPagePanel';
import { ReceivedPageRow } from '@/components/chat/sharePages/received/ReceivedPagesList';
import { BusyDots } from '@/components/ui/busy-dots';
import { useOfflinePagesLink } from '@/hooks/useOfflinePagesLink';
import { usePhonePagesList } from '@/hooks/usePhonePagesList';
import { useI18n } from '@/lib/i18n';

import { MobileConnectionWelcome, type MobileConnectionNotice } from './MobileConnectionWelcome';
import { MobileFullscreenSurface } from './MobileFullscreenSurface';

export function MobileDisconnectedHome({ onConnected, notice }: { onConnected: () => void; notice?: MobileConnectionNotice | null }) {
  const [pagesOpen, setPagesOpen] = React.useState(false);
  const openPages = React.useCallback(() => setPagesOpen(true), []);
  useOfflinePagesLink(openPages);
  return (
    <>
      <MobileConnectionWelcome onConnected={onConnected} notice={notice} />
      {pagesOpen ? <MobileOfflinePages onClose={() => setPagesOpen(false)} /> : null}
    </>
  );
}

function MobileOfflinePages({ onClose }: { onClose: () => void }) {
  const { t } = useI18n();
  const pages = usePhonePagesList();
  const [open, setOpen] = React.useState<{ receivedId: string; title: string } | null>(null);
  const caption = t('contextPanel.mode.pages');
  return (
    <>
      <MobileFullscreenSurface open onClose={onClose} ariaLabel={caption} title={caption}>
        {pages === null ? (
          <p className="p-6 text-center text-sm text-muted-foreground">{t('chat.sharedPage.list.loading')}<BusyDots /></p>
        ) : pages.length === 0 ? (
          <p className="p-6 text-center text-sm text-muted-foreground">{t('chat.sharedPage.list.empty')}</p>
        ) : (
          <ul className="flex flex-col gap-0.5 overflow-y-auto p-2" aria-label={caption}>
            {pages.map((page) => <ReceivedPageRow key={page.receivedId} page={page} onOpen={(item, title) => setOpen({ receivedId: item.receivedId, title })} />)}
          </ul>
        )}
      </MobileFullscreenSurface>
      {open ? (
        <MobileFullscreenSurface open onClose={() => setOpen(null)} ariaLabel={open.title} title={open.title}>
          <ReceivedPagePanel receivedId={open.receivedId} canAddToChat={false} />
        </MobileFullscreenSurface>
      ) : null}
    </>
  );
}
