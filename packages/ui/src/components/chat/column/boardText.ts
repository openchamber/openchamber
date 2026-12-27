import type { BoardRow } from '@/hooks/useLeadBoard';
import type { useI18n } from '@/lib/i18n';

type Translate = ReturnType<typeof useI18n>['t'];

const MINUTE_MS = 60_000;
const HOUR_MINUTES = 60;
const DAY_MINUTES = 24 * HOUR_MINUTES;

export function boardAge(ms: number, locale: string): string {
  const unit = (value: number, name: 'minute' | 'hour' | 'day') => value.toLocaleString(locale, { style: 'unit', unit: name, unitDisplay: 'narrow' });
  const minutes = Math.floor(Math.max(0, ms) / MINUTE_MS);
  if (minutes < 1) return `<${unit(1, 'minute')}`;
  if (minutes < HOUR_MINUTES) return unit(minutes, 'minute');
  if (minutes >= 2 * DAY_MINUTES) return unit(Math.floor(minutes / DAY_MINUTES), 'day');
  const rest = minutes % HOUR_MINUTES;
  return `${unit(Math.floor(minutes / HOUR_MINUTES), 'hour')}${rest ? ` ${unit(rest, 'minute')}` : ''}`;
}

export const boardAgo = (t: Translate, at: number, now: number): string => {
  const minutes = Math.floor(Math.max(0, now - at) / MINUTE_MS);
  if (minutes < 1) return t('common.relative.justNow');
  if (minutes < 60) return t('common.relative.minutesAgoShort', { count: minutes });
  const hours = Math.floor(minutes / 60);
  if (hours < 24) return t('common.relative.hoursAgoShort', { count: hours });
  return t('common.relative.daysAgoShort', { count: Math.floor(hours / 24) });
};

export const boardCount = (value: number, locale: string) => value.toLocaleString(locale, { notation: 'compact', maximumFractionDigits: 1 });

export const boardMoney = (value: number, locale: string) => value.toLocaleString(locale, {
  style: 'currency', currency: 'USD', currencyDisplay: 'narrowSymbol', maximumFractionDigits: value >= 100 ? 0 : 2,
});

const waiting = ({ name, at, of }: NonNullable<BoardRow['cause']>, now: number, t: Translate) => {
  const what = name ? t('chat.leadDigest.track.waitingFor', { what: name }) : t('chat.leadDigest.track.waiting');
  if (at === undefined) return what;
  const elapsed = Math.floor(Math.max(0, now - at) / MINUTE_MS);
  return `${what} · ${of === undefined ? t('chat.leadDigest.track.elapsed', { elapsed }) : t('chat.leadDigest.track.elapsedOf', { elapsed, minutes: Math.round(of) })}`;
};

export function boardCause({ cause, state }: BoardRow, now: number, locale: string, t: Translate): string {
  if (!cause) return state === 'ready' ? t('lead.board.cause.ready') : '';
  const { code, name = '', count = 0, of = 0, at = now } = cause;
  switch (code) {
    case 'waits': return waiting(cause, now, t);
    case 'silent': return t('lead.board.cause.silent', { time: boardAge(now - at, locale) });
    case 'noSlot':
    case 'agents': return t(`lead.board.cause.${code}`, { count: count.toLocaleString(locale), of: of.toLocaleString(locale) });
    case 'budgetStopped': return t('lead.board.cause.budgetStopped', { count: boardCount(count, locale), of: boardCount(of, locale) });
    case 'workerBusy':
    case 'dependsOn': return t('lead.board.cause.after', { name });
    case 'lockHeld': return t('lead.board.cause.lockHeld', { name });
    case 'returned': return t('lead.board.cause.returned', { count: count.toLocaleString(locale) });
    case 'toJudge':
    case 'waitsAcceptance':
    case 'settlesCheck': return t('lead.board.cause.toJudge');
    case 'noResult':
    case 'idle': return t('lead.board.cause.noResult');
    case 'failed': return t('chat.leadDigest.track.failed');
    case 'stopping': return t('lead.poolStopping');
    case 'notStarted':
    case 'asksInSession':
    case 'needsLead':
    case 'machineSilent':
    case 'squadPaused':
    case 'checkRuns':
    case 'correctionLimit':
    case 'declined':
    case 'proof':
    case 'joining':
    case 'didNotLand':
    case 'landsAfterAccept':
    case 'inQueue':
    case 'landingOff':
    case 'notSubmitted':
    case 'onBranch':
    case 'capReached': return t(`lead.board.cause.${code}`);
    default: return '';
  }
}

export function boardUnread(unread: readonly string[], t: Translate): string {
  return unread.map((source) => {
    switch (source) {
      case 'sessions': return t('lead.board.unread.sessions');
      case 'squads': return t('lead.board.unread.squads');
      case 'workflow runs': return t('lead.board.unread.runs');
      case 'landings': return t('lead.board.unread.landings');
      case 'budgets': return t('lead.board.unread.budgets');
      default: return source;
    }
  }).join(', ');
}
