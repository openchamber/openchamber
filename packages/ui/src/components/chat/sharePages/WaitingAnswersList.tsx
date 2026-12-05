import { Icon } from '@/components/icon/Icon';
import { Button } from '@/components/ui/button';
import { useI18n } from '@/lib/i18n';
import type { WaitingPage } from '@/lib/share-pages/api';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';

import { RecipientRow } from './RecipientRow';
import { formatMoment, useMinuteClock } from './recipientTime';
import { reloadWaitingAnswers, useWaitingAnswersStore } from './waitingAnswersStore';

export function WaitingAnswersSection({ onOpenSession }: { onOpenSession: (sessionId: string) => void }) {
  const { t } = useI18n();
  const { pages, turnedOff } = useWaitingAnswersStore();
  if (turnedOff || !pages?.length) return null;
  return (
    <section className="flex flex-col gap-1.5 p-2" aria-label={t('chat.sharePage.waiting.caption')}>
      <h3 className="px-1 typography-ui-label font-medium oc-group-label">{t('chat.sharePage.waiting.caption')}</h3>
      <ul className="flex flex-col gap-2">
        {pages.map((page) => <WaitingPageItem key={`${page.sessionId}\n${page.callId}`} page={page} onOpenSession={onOpenSession} />)}
      </ul>
    </section>
  );
}

function WaitingPageItem({ page, onOpenSession }: { page: WaitingPage; onOpenSession: (sessionId: string) => void }) {
  const { t } = useI18n();
  const now = useMinuteClock();
  const sessionTitle = useGlobalSessionsStore((state) => state.entityById.get(page.sessionId)?.title ?? null);
  const title = page.title || t('chat.htmlRender.untitled');
  const { time, sameDay } = formatMoment(Math.max(...page.recipients.map((recipient) => recipient.sentAt)), now);
  const sent = sameDay ? t('chat.sharePage.waiting.sentAt', { time }) : t('chat.sharePage.waiting.sentOn', { date: time });
  return (
    <li className="min-w-0 oc-tile rounded-xl px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="send-plane" className="size-4 shrink-0 text-muted-foreground" />
        <span className="min-w-0 truncate typography-ui-label text-foreground" dir="auto" title={title}>{title}</span>
        <Button type="button" size="sm" variant="ghost" className="ms-auto shrink-0" onClick={() => onOpenSession(page.sessionId)}>
          {t('chat.sharePage.waiting.openChat')}
        </Button>
      </div>
      <p className="flex min-w-0 items-center gap-1 text-xs text-muted-foreground">
        {sessionTitle ? (
          <>
            <span dir="auto" className="min-w-0 truncate" title={sessionTitle}>{sessionTitle}</span>
            <span aria-hidden>·</span>
          </>
        ) : null}
        <span className="shrink-0">{sent}</span>
      </p>
      <ul className="mt-2 flex flex-col gap-2">
        {page.recipients.map((recipient) => (
          <RecipientRow
            key={recipient.recipientId}
            sessionId={page.sessionId}
            callId={page.callId}
            recipient={recipient}
            documentReady={page.documentReady}
            dismissable
            onGroup={reloadWaitingAnswers}
            reload={reloadWaitingAnswers}
            onTurnedOff={reloadWaitingAnswers}
          />
        ))}
      </ul>
    </li>
  );
}
