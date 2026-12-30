import React from 'react';

import { inboxEntries } from '@/components/chat/sharePages/inbox/inboxModel';
import { PagesInboxRow } from '@/components/chat/sharePages/inbox/PagesInbox';
import { SharedPageView } from '@/components/chat/sharePages/inbox/SharedPageView';
import type { SharedPageRoute } from '@/components/chat/sharePages/pageRoute';
import { useMinuteClock } from '@/components/chat/sharePages/recipientTime';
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
  const now = useMinuteClock();
  const [open, setOpen] = React.useState<{ route: SharedPageRoute; title: string } | null>(null);
  const caption = t('contextPanel.mode.pages');
  const untitled = t('chat.sharedPage.untitled');
  const entries = React.useMemo(
    () => inboxEntries(pages ?? [], [], now, untitled).filter((entry) => !entry.archived).sort((left, right) => right.at - left.at),
    [now, pages, untitled],
  );
  if (!pages?.length) return null;
  return (
    <>
      <MobileFullscreenSurface open onClose={onClose} ariaLabel={caption} title={caption}>
        <ul className="flex flex-col gap-0.5 overflow-y-auto p-2" aria-label={caption}>
          {entries.map((entry) => <PagesInboxRow key={entry.key} entry={entry} now={now} onOpen={(route, title) => setOpen({ route, title })} />)}
        </ul>
      </MobileFullscreenSurface>
      {open ? (
        <SharedPageView route={open.route} title={open.title} onClose={() => setOpen(null)} canAddToChat={false} />
      ) : null}
    </>
  );
}
