import React from 'react';

import type { IconName } from '@/components/icon/icons';
import { useI18n } from '@/lib/i18n';
import { getCurrentIntlLocale } from '@/lib/i18n/intl';
import type { I18nKey } from '@/lib/i18n/messages/en';
import type { SavedWorkflow } from '@/lib/workflows/api';
import type { WorkflowRun } from '@/lib/workflows/model';
import { useRunOwners, type RunOwner } from '@/lib/workflows/runOwners';

const DAY_MS = 24 * 60 * 60 * 1000;

const startOfDay = (at: number): number => {
  const date = new Date(at);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
};

export const useRunTimeLabel = (): ((at: number) => string) => {
  const { t } = useI18n();
  return React.useCallback((at: number) => {
    const locale = getCurrentIntlLocale();
    const time = new Intl.DateTimeFormat(locale, { hour: '2-digit', minute: '2-digit' }).format(at);
    const today = startOfDay(Date.now());
    if (at >= today) return time;
    if (at >= today - DAY_MS) return t('common.date.yesterdayWithTime', { time });
    return new Intl.DateTimeFormat(locale, { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' }).format(at);
  }, [t]);
};

export type SessionTitles = (sessionId: string) => RunOwner;

export const useSessionTitles = (runs: readonly WorkflowRun[]): SessionTitles => {
  const ownerIds = React.useMemo(() => runs.flatMap((run) => (run.parentSessionId ? [run.parentSessionId] : [])), [runs]);
  return useRunOwners(ownerIds);
};

export const useOwnerLabel = (): ((owner: RunOwner) => string) => {
  const { t } = useI18n();
  return React.useCallback((owner: RunOwner) => (
    owner.deleted ? t('workflows.panel.origin.deletedSession') : owner.title || t('workflows.panel.picker.untitledSession')
  ), [t]);
};

const TRIGGER_ORIGIN = {
  cron: 'workflows.panel.origin.cron',
  event: 'workflows.panel.origin.event',
  webhook: 'workflows.panel.origin.webhook',
} as const satisfies Record<NonNullable<WorkflowRun['trigger']>['kind'], I18nKey>;

export const useRunOrigin = (titles: SessionTitles): ((run: WorkflowRun) => string) => {
  const { t } = useI18n();
  const ownerLabel = useOwnerLabel();
  return React.useCallback((run: WorkflowRun) => {
    if (run.trigger) return t(TRIGGER_ORIGIN[run.trigger.kind]);
    if (!run.parentSessionId) return t('workflows.panel.origin.none');
    return ownerLabel(titles(run.parentSessionId));
  }, [ownerLabel, t, titles]);
};

export const runSpan = (run: WorkflowRun, now: number): number | null => {
  if (run.startedAt === undefined) return null;
  return (run.endedAt ?? now) - run.startedAt;
};

export const savedWorkflowIcon = (workflow: SavedWorkflow): IconName => {
  const triggers = workflow.triggers ?? [];
  if (triggers.some((trigger) => 'webhook' in trigger)) return 'link';
  if (triggers.some((trigger) => 'cron' in trigger)) return 'calendar-schedule';
  if (triggers.length > 0) return 'flashlight';
  return 'file-list-2';
};
