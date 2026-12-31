import React from 'react';
import { useI18n, type Locale } from '@/lib/i18n';
import { formatRetryCountdown } from '@/lib/retryCountdown';
import { useChatSessionSelection } from '@/components/chat/chatColumnSession';
import { useActivityRow } from './useActivityRow';
import { usePhoneLayout } from './usePhoneLayout';
import { useDurationTickerNow } from './useDurationTicker';

export type RetryInfo = { attempt?: number; next?: number; resetsAt?: number };

const formatLimitReset = (t: ReturnType<typeof useI18n>['t'], locale: Locale, at: number): string => {
  const date = new Date(at);
  const time = date.toLocaleTimeString(locale, { hour: 'numeric', minute: '2-digit' });
  if (date.toDateString() === new Date().toDateString()) return t('chat.agentStatus.limit.today', { time });
  return t('chat.agentStatus.limit.later', { date: date.toLocaleDateString(locale, { month: 'short', day: 'numeric' }), time });
};

export function useRetryText(retryInfo: RetryInfo | null | undefined): { text: string; sentence: string } | null {
  const { t, locale } = useI18n();
  const next = retryInfo?.next;
  const attempt = retryInfo?.attempt;
  const row = useActivityRow();
  const phone = usePhoneLayout();
  const { sessionId } = useChatSessionSelection();
  const tick = useDurationTickerNow(Boolean(next && next > 0));
  const { target, seenAt } = React.useMemo(() => ({
    target: next && next > 0 ? row.retryDeadline(sessionId, attempt, next) : null,
    seenAt: Date.now(),
  }), [row, sessionId, attempt, next]);
  const again = attempt && attempt > 1 ? attempt : null;

  if (!retryInfo) return null;

  const seconds = target === null ? 0 : Math.ceil(Math.max(0, target - Math.max(tick, seenAt)) / 1000);
  const time = seconds > 0 ? formatRetryCountdown(seconds, locale) : null;
  const retrying = time && again ? t('chat.agentStatus.retry.inAttempt', { time, attempt: again })
    : time ? t('chat.agentStatus.retry.in', { time })
      : again ? t('chat.agentStatus.retry.attempt', { attempt: again })
        : t('chat.agentStatus.retry');
  const resetsAt = retryInfo.resetsAt;
  if (resetsAt !== undefined && resetsAt > (target ?? Date.now())) {
    const limit = formatLimitReset(t, locale, resetsAt);
    const sentence = `${limit} · ${retrying}`;
    return { text: phone ? limit : sentence, sentence };
  }
  const clause = time ? t('chat.agentStatus.retry.in', { time }) : t('chat.agentStatus.retry');
  return { text: phone ? clause : retrying, sentence: retrying };
}
