import React from 'react';
import { Icon } from '@/components/icon/Icon';
import { useAskedText } from '@/components/overview/useOverviewData';
import type { SessionAsk } from '@/hooks/useNeedsYou';
import { useI18n } from '@/lib/i18n';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useSessionsByIds } from '@/sync/live-session-hooks';
import { useSessionRecordDemand } from '@/sync/use-sync';
import { openLeadSession } from './openLeadSession';

function AskRow({ item, liveTitle, origin, onNavigate }: { item: SessionAsk; liveTitle: string | undefined; origin?: string; onNavigate?: () => void }) {
  const { t } = useI18n();
  const askedText = useAskedText();
  const { sessionId, nodeId, ask } = item;
  const listedTitle = useGlobalSessionsStore((state) => state.entityById.get(sessionId)?.title);
  useSessionRecordDemand(sessionId, true);
  return <li data-lead-ask={sessionId}>
    <button type="button" onClick={() => void openLeadSession({ sessionId, nodeId }, onNavigate)}
      className="flex w-full min-w-0 items-start gap-2 rounded-lg px-2 py-2 text-start typography-meta transition-colors hover:bg-interactive-hover focus-visible:bg-interactive-hover pointer-coarse:min-h-11">
      <Icon name={ask.kind === 'permission' ? 'shield' : 'question'} aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-status-warning" />
      <span className="min-w-0 flex-1">
        <bdi className="oc-ui-start-align line-clamp-2 font-medium text-foreground">{liveTitle || listedTitle || t('sessions.sidebar.session.untitled')}</bdi>
        {origin ? <span className="block text-muted-foreground">{t('chat.leadDigest.question.from', { session: origin })}</span> : null}
        <span dir="auto" className="oc-ui-start-align line-clamp-2 text-[var(--oc-text-intermediate)]">{askedText(ask) || t('lead.board.cause.asksInSession')}</span>
      </span>
      <Icon name="arrow-right-s" aria-hidden="true" className="mt-0.5 size-4 shrink-0 text-muted-foreground" />
    </button>
  </li>;
}

export function LeadAsks({ asks, origins, onNavigate }: { asks: readonly SessionAsk[]; origins?: ReadonlyMap<string, string>; onNavigate?: () => void }) {
  const ids = React.useMemo(() => asks.map(({ sessionId }) => sessionId), [asks]);
  const sessions = useSessionsByIds(ids);
  return asks.map((item, index) => <AskRow key={item.sessionId} item={item} origin={origins?.get(item.sessionId)} liveTitle={sessions[index]?.title} onNavigate={onNavigate} />);
}
