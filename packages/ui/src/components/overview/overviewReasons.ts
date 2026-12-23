import type { I18nKey } from '@/lib/i18n';
import type { OverviewDoneSignal, OverviewSessionSections, OverviewVeto, OverviewWaitingReason } from '@/lib/overview/overviewModel';
import { isSessionInWork } from '@/lib/sessionWorkMetadata';

export const WAITING_KEY = {
  permission: 'overview.reason.permission',
  question: 'overview.reason.question',
  error: 'overview.reason.error',
  conflict: 'overview.reason.conflict',
  checks: 'overview.reason.checks',
  waitingOnYou: 'overview.reason.waitingOnYou',
  finished: 'overview.reason.finished',
} satisfies Record<OverviewWaitingReason, I18nKey>;

export const SIGNAL_KEY = {
  merged: 'overview.signal.merged',
  issueClosed: 'overview.signal.issueClosed',
  issueDropped: 'overview.signal.issueDropped',
  hint: 'overview.signal.hint',
} satisfies Record<OverviewDoneSignal, I18nKey>;

export const VETO_KEY = {
  failed: 'overview.veto.failed',
  suggestion: 'overview.veto.suggestion',
  uncommitted: 'overview.veto.uncommitted',
} satisfies Record<OverviewVeto, I18nKey>;

type WaitingRow = OverviewSessionSections['waiting'][number];

export const dismissibleWaits = (sections: OverviewSessionSections, { workEnabled, answeringId }: { workEnabled: boolean; answeringId: string | undefined }): WaitingRow[] => (
  workEnabled ? sections.waiting.filter((row) => row.reason === 'waitingOnYou' && isSessionInWork(row.session) && row.session.id !== answeringId) : []
);
