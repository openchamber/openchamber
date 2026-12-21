import React from 'react';
import { create } from 'zustand';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { useSharedPagesFeeds } from '@/hooks/useSharedPagesFeeds';
import { getCurrentIntlLocale, useI18n, type I18nKey } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

import type { SharedPageRoute } from '../pageRoute';
import { reloadReceivedPages, useReceivedPagesStore } from '../received/receivedPagesStore';
import { useReceivedPageBases } from '../received/useReceivedPage';
import { useMinuteClock } from '../recipientTime';
import { reloadSentPages, useSentPagesStore } from '../sentPagesStore';
import { AddPageDialog } from './AddPageDialog';
import { groupInbox, inboxEntries, inboxPeople, type InboxEntry, type InboxFilter, type InboxSection, type InboxStatus, type InboxView } from './inboxModel';

const useInboxView = create<InboxView & { searchOpen: boolean }>()(() => ({ filter: 'all', query: '', archived: false, searchOpen: false }));

type StatusLook = { icon: IconName; key: I18nKey; alert?: boolean };

const STATUS_LOOK = {
  reply: { icon: 'question', key: 'chat.sharedPage.status.waiting' },
  pin: { icon: 'key', key: 'chat.sharedPage.inbox.status.pin' },
  draft: { icon: 'edit', key: 'chat.sharedPage.inbox.status.draft' },
  delivery: { icon: 'link', key: 'chat.sharedPage.inbox.status.delivery' },
  failed: { icon: 'error-warning', key: 'chat.sharedPage.inbox.status.failed', alert: true },
  notDelivered: { icon: 'error-warning', key: 'chat.sharedPage.inbox.status.notDelivered', alert: true },
  waiting: { icon: 'time', key: 'chat.sharedPage.inbox.status.waiting' },
  answerSent: { icon: 'checkbox-circle', key: 'chat.sharedPage.status.answerSent' },
  answered: { icon: 'checkbox-circle', key: 'chat.sharedPage.inbox.status.answered' },
  readOnly: { icon: 'eye', key: 'chat.sharedPage.status.readOnly' },
  sent: { icon: 'send-plane', key: 'chat.sharedPage.inbox.status.sent' },
  expired: { icon: 'timer', key: 'chat.sharedPage.status.expired' },
  locked: { icon: 'lock', key: 'chat.sharedPage.status.locked' },
  answeredElsewhere: { icon: 'checkbox-circle', key: 'chat.sharedPage.status.answeredElsewhere' },
  cancelled: { icon: 'close-circle', key: 'chat.sharedPage.status.cancelled' },
  missing: { icon: 'error-warning', key: 'chat.sharedPage.status.missing' },
} satisfies Record<InboxStatus, StatusLook>;

const statusLook = (entry: InboxEntry): StatusLook => (
  entry.kind === 'sent' && entry.status === 'cancelled'
    ? { icon: 'close-circle', key: 'chat.sharedPage.inbox.status.withdrawn' }
    : STATUS_LOOK[entry.status]
);

const SECTION_KEYS = {
  needsYou: 'chat.sharedPage.inbox.section.needsYou',
  waiting: 'chat.sharedPage.inbox.section.waiting',
  recent: 'chat.sharedPage.inbox.section.recent',
} satisfies Record<InboxSection, I18nKey>;

const FILTERS = [
  { id: 'all', key: 'chat.sharedPage.inbox.filter.all' },
  { id: 'received', key: 'chat.sharedPage.inbox.filter.received' },
  { id: 'sent', key: 'chat.sharedPage.inbox.filter.sent' },
] satisfies { id: InboxFilter; key: I18nKey }[];

const formatDay = (at: number, now: number): string => {
  const locale = getCurrentIntlLocale();
  const date = new Date(at);
  const today = new Date(now);
  if (date.toDateString() === today.toDateString()) {
    return new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(date);
  }
  return new Intl.DateTimeFormat(locale, date.getFullYear() === today.getFullYear()
    ? { month: 'short', day: 'numeric' }
    : { year: 'numeric', month: 'short', day: 'numeric' }).format(date);
};

const formatPeople = (people: string[]): string => (
  people.length ? new Intl.ListFormat(getCurrentIntlLocale(), { style: 'narrow', type: 'unit' }).format(people) : ''
);

export function PagesInbox({ onOpen }: { onOpen: (route: SharedPageRoute, title: string) => void }) {
  const { t } = useI18n();
  useSharedPagesFeeds();
  const view = useInboxView();
  const received = useReceivedPagesStore();
  const sent = useSentPagesStore();
  const now = useMinuteClock();
  const sessionTitles = useGlobalSessionsStore((state) => state.entityById);
  const bases = useReceivedPageBases();
  const [adding, setAdding] = React.useState(false);

  const untitled = t('chat.sharedPage.untitled');
  const entries = React.useMemo(
    () => inboxEntries(received.pages ?? [], sent.pages ?? [], now, untitled),
    [now, received.pages, sent.pages, untitled],
  );
  const groups = React.useMemo(
    () => groupInbox(entries, view, (sessionId) => sessionTitles.get(sessionId)?.title ?? null),
    [entries, sessionTitles, view],
  );

  const turnedOff = received.turnedOff && sent.turnedOff;
  const loading = (received.pages === null && !received.turnedOff && !received.error) || (sent.pages === null && !sent.turnedOff && !sent.error);
  const failed = (received.pages === null && Boolean(received.error)) || (sent.pages === null && Boolean(sent.error));

  const message = (text: React.ReactNode) => (
    <div className="flex flex-1 items-center justify-center p-6 text-center text-sm text-muted-foreground">{text}</div>
  );
  const emptyKey: I18nKey = view.query.trim() ? 'chat.sharedPage.inbox.empty.search'
    : view.archived ? 'chat.sharedPage.inbox.empty.archived'
      : view.filter === 'received' ? 'chat.sharedPage.list.empty'
        : view.filter === 'sent' ? 'chat.sharedPage.inbox.empty.sent'
          : 'chat.sharedPage.inbox.empty.all';

  let body: React.ReactNode;
  if (turnedOff) body = message(t('chat.sharedPage.turnedOff'));
  else if (groups.length > 0) {
    body = (
      <div className="flex flex-col gap-3 p-2" aria-label={t('contextPanel.mode.pages')}>
        {groups.map((group) => (
          <section key={group.section ?? 'archived'} className="flex flex-col" aria-label={group.section ? t(SECTION_KEYS[group.section]) : t('chat.sharedPage.inbox.archive.caption')}>
            <h3 className="px-2.5 pb-1 pt-1 typography-ui-label oc-group-label">
              {group.section ? t(SECTION_KEYS[group.section]) : t('chat.sharedPage.inbox.archive.caption')}
            </h3>
            <ul className="flex flex-col gap-0.5">
              {group.entries.map((entry) => <PagesInboxRow key={entry.key} entry={entry} now={now} onOpen={onOpen} />)}
            </ul>
          </section>
        ))}
      </div>
    );
  } else if (failed) {
    body = message(
      <span className="flex items-center gap-2">
        {t('chat.sharedPage.list.loadFailed')}
        <Button type="button" size="xs" variant="ghost" onClick={() => { reloadReceivedPages(); reloadSentPages(); }}>{t('chat.sharedPage.retry')}</Button>
      </span>,
    );
  } else if (loading) body = message(<>{t('chat.sharedPage.list.loading')}<BusyDots /></>);
  else body = message(t(emptyKey));

  return (
    <div className="flex min-h-full flex-col">
      <PagesInboxToolbar canAdd={bases.length > 0 && !turnedOff} onAdd={() => setAdding(true)} />
      {body}
      <AddPageDialog open={adding} onOpenChange={setAdding} bases={bases} onOpen={onOpen} />
    </div>
  );
}

function PagesInboxToolbar({ canAdd, onAdd }: { canAdd: boolean; onAdd: () => void }) {
  const { t } = useI18n();
  const { filter, query, archived, searchOpen } = useInboxView();
  const toggleSearch = () => useInboxView.setState(searchOpen ? { searchOpen: false, query: '' } : { searchOpen: true });

  const iconButton = (label: string, icon: IconName, onClick: () => void, pressed?: boolean, disabled?: boolean) => (
    <Tooltip>
      <TooltipTrigger asChild>
        <Button
          type="button"
          variant="ghost"
          size="sm"
          aria-label={label}
          aria-pressed={pressed}
          disabled={disabled}
          onClick={onClick}
          className={cn('size-7 shrink-0 p-0 pointer-coarse:size-9', pressed && 'bg-interactive-selection text-interactive-selection-foreground')}
        >
          <Icon name={icon} className="size-3.5" />
        </Button>
      </TooltipTrigger>
      <TooltipContent side="bottom" sideOffset={6}>{label}</TooltipContent>
    </Tooltip>
  );

  return (
    <div className="sticky top-0 z-10 flex min-h-10 shrink-0 items-center gap-1 bg-background px-2 py-1.5">
      {searchOpen ? (
        <Input
          autoFocus
          inputSize="compact"
          value={query}
          aria-label={t('chat.sharedPage.inbox.search.label')}
          placeholder={t('chat.sharedPage.inbox.search.placeholder')}
          className="min-w-0 flex-1"
          onChange={(event) => useInboxView.setState({ query: event.currentTarget.value })}
          onKeyDown={(event) => {
            if (event.key !== 'Escape') return;
            event.stopPropagation();
            useInboxView.setState({ searchOpen: false, query: '' });
          }}
        />
      ) : (
        <nav className="flex min-w-0 flex-1 items-center gap-1 overflow-x-auto scrollbar-none" aria-label={t('chat.sharedPage.inbox.filter.label')}>
          {FILTERS.map((option) => (
            <button
              key={option.id}
              type="button"
              aria-pressed={filter === option.id}
              onClick={() => useInboxView.setState({ filter: option.id })}
              className={cn(
                'flex h-7 shrink-0 items-center rounded-md px-2 typography-ui-label transition-colors pointer-coarse:h-9',
                'focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring',
                filter === option.id
                  ? 'bg-interactive-selection text-interactive-selection-foreground'
                  : 'text-muted-foreground hover:text-foreground',
              )}
            >
              {t(option.key)}
            </button>
          ))}
        </nav>
      )}
      {iconButton(searchOpen ? t('chat.search.close') : t('chat.sharedPage.inbox.search.label'), searchOpen ? 'close' : 'search', toggleSearch, searchOpen)}
      {iconButton(
        archived ? t('chat.sharedPage.inbox.archive.hide') : t('chat.sharedPage.inbox.archive.show'),
        'inbox-archive',
        () => useInboxView.setState({ archived: !archived }),
        archived,
      )}
      {iconButton(t('chat.sharedPage.add.title'), 'add', onAdd, undefined, !canAdd)}
    </div>
  );
}

export function PagesInboxRow({ entry, now, onOpen }: {
  entry: InboxEntry;
  now: number;
  onOpen: (route: SharedPageRoute, title: string) => void;
}) {
  const { t } = useI18n();
  const look = statusLook(entry);
  const status = t(look.key);
  const people = formatPeople(inboxPeople(entry));
  const keysChanged = entry.kind === 'received' && entry.page.sender?.contact === 'keys-changed';
  const details = [entry.section === 'needsYou' ? status : null, people || null, formatDay(entry.at, now)].filter(Boolean).join(' · ');
  return (
    <li>
      <button
        type="button"
        data-page-key={entry.key}
        onClick={() => onOpen(entry.route, entry.title)}
        className="flex w-full min-w-0 flex-col gap-0.5 rounded-lg px-2.5 py-1.5 text-start transition-colors hover:bg-[var(--interactive-hover)] pointer-coarse:min-h-11"
      >
        <span className="flex w-full min-w-0 items-center gap-1.5">
          <Icon name={entry.kind === 'sent' ? 'send-plane' : 'pages'} className="size-3.5 shrink-0 text-muted-foreground" />
          <span className="sr-only">{t(entry.kind === 'sent' ? 'chat.sharedPage.inbox.filter.sent' : 'chat.sharedPage.inbox.filter.received')}</span>
          <span dir="auto" title={entry.title} className="min-w-0 flex-1 truncate oc-ui-start-align text-sm text-foreground">{entry.title}</span>
          <span title={status} className={cn('flex shrink-0', look.alert ? 'text-[var(--status-error)]' : 'text-muted-foreground')}>
            <Icon name={look.icon} className="size-3.5" />
            <span className="sr-only">{status}</span>
          </span>
        </span>
        <span className="flex w-full min-w-0 items-center gap-1 text-xs text-muted-foreground">
          {keysChanged ? (
            <span className="flex max-w-[60%] shrink-0 items-center gap-1 text-[var(--status-warning)]" title={t('chat.sharedPage.account.keysChanged')}>
              <Icon name="alert" className="size-3.5 shrink-0" />
              <span className="min-w-0 truncate">{t('chat.sharedPage.inbox.keysChanged')}</span>
              <span aria-hidden>·</span>
            </span>
          ) : null}
          <span dir="auto" className="min-w-0 truncate" title={details}>{details}</span>
        </span>
      </button>
    </li>
  );
}
