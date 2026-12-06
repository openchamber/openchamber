import type { ReactNode } from 'react';

import { Icon } from '@/components/icon/Icon';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { ReceivedPageItem } from '@/lib/received-pages/api';

import { useSharedPagesFeeds } from '@/hooks/useSharedPagesFeeds';

import { NotComparedBadge, OpenChamberBadge } from '../accountBadges';
import { reloadReceivedPages, useReceivedPagesStore } from './receivedPagesStore';
import { receivedStatusLook } from './status';

export function ReceivedPagesList({ onOpen, captioned = false }: { onOpen: (page: ReceivedPageItem, title: string) => void; captioned?: boolean }) {
  const { t } = useI18n();
  useSharedPagesFeeds();
  const { pages, error, turnedOff } = useReceivedPagesStore();
  if (captioned && (turnedOff || !pages?.length)) return null;

  const message = (text: ReactNode) => (
    <div className="flex h-full items-center justify-center p-6 text-center text-sm text-muted-foreground">{text}</div>
  );
  if (turnedOff) return message(t('chat.sharedPage.turnedOff'));
  if (pages === null) {
    return message(error ? (
      <span className="flex items-center gap-2">
        {t('chat.sharedPage.list.loadFailed')}
        <Button type="button" size="xs" variant="ghost" onClick={reloadReceivedPages}>{t('chat.sharedPage.retry')}</Button>
      </span>
    ) : <>{t('chat.sharedPage.list.loading')}<BusyDots /></>);
  }
  if (pages.length === 0) return message(t('chat.sharedPage.list.empty'));

  const list = (
    <ul className="flex flex-col gap-0.5 overflow-y-auto p-2" aria-label={captioned ? t('chat.sharedPage.list.receivedCaption') : t('contextPanel.mode.pages')}>
      {pages.map((page) => <ReceivedPageRow key={page.receivedId} page={page} onOpen={onOpen} />)}
    </ul>
  );
  if (!captioned) return list;
  return (
    <section className="flex flex-col pt-2">
      <h3 className="px-3 typography-ui-label font-medium oc-group-label">{t('chat.sharedPage.list.receivedCaption')}</h3>
      {list}
    </section>
  );
}

export function ReceivedPageRow({ page, onOpen }: { page: ReceivedPageItem; onOpen: (page: ReceivedPageItem, title: string) => void }) {
  const { t } = useI18n();
  const title = page.title || t('chat.sharedPage.untitled');
  const look = receivedStatusLook(page);
  return (
    <li>
      <button
        type="button"
        onClick={() => onOpen(page, title)}
        className="flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-2.5 py-2 text-start transition-colors hover:bg-[var(--interactive-hover)] pointer-coarse:min-h-11"
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <Icon name="pages" className="size-3.5 shrink-0 text-muted-foreground" />
          <span dir="auto" title={title} className="min-w-0 truncate oc-ui-start-align text-sm text-foreground">{title}</span>
        </span>
        <span className="flex w-full min-w-0 items-center gap-1 text-xs text-muted-foreground">
          {page.via === 'account' && page.sender ? (
            <>
              <span dir="auto" className="min-w-0 shrink truncate">{page.sender.label}</span>
              <OpenChamberBadge />
              {page.sender.contact === 'unconfirmed' ? <NotComparedBadge /> : null}
            </>
          ) : <span dir="ltr" className="min-w-0 shrink truncate">{page.host}</span>}
        </span>
        <span className="flex w-full min-w-0 items-start gap-1 text-xs text-muted-foreground" style={look.color ? { color: look.color } : undefined}>
          <Icon name={look.icon} className="size-3.5 shrink-0" />
          <span className="min-w-0 wrap-anywhere">{t(look.key)}</span>
        </span>
        {page.sender?.contact === 'keys-changed' ? (
          <span className="flex w-full min-w-0 items-center gap-1 text-xs text-[var(--status-warning)]">
            <Icon name="alert" className="size-3.5 shrink-0" />
            <span className="min-w-0 truncate">{t('chat.sharedPage.account.keysChanged')}</span>
          </span>
        ) : null}
      </button>
    </li>
  );
}
