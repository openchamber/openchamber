import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { formatTimestampForDisplay } from '@/components/chat/message/timeFormat';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useUIStore } from '@/stores/useUIStore';
import type { GitQuickPushRecord, GitQuickPushStepStatus } from '@maduoduo/ui/stores/useGitQuickPushStore';

const STEP_LABEL_KEYS = {
  check: 'gitView.quickPush.steps.check',
  commit: 'gitView.quickPush.steps.commit',
  sync: 'gitView.quickPush.steps.sync',
  push: 'gitView.quickPush.steps.push',
} as const;

const stepIcon = (status: GitQuickPushStepStatus) => {
  if (status === 'done') return <Icon name="checkbox-circle" className="size-3.5 text-[var(--status-success)]" />;
  if (status === 'failed') return <Icon name="close-circle" className="size-3.5 text-[var(--status-error)]" />;
  if (status === 'running') return <Icon name="loader-4" className="size-3.5 animate-spin text-muted-foreground" />;
  if (status === 'skipped') return <Icon name="subtract" className="size-3.5 text-muted-foreground" />;
  return <Icon name="checkbox-blank-circle-fill" className="size-3.5 text-muted-foreground/40" />;
};

export const GitQuickPushRecordRow = React.memo(function GitQuickPushRecordRow({
  record,
  isLastInFlow = false,
}: {
  record: GitQuickPushRecord;
  isLastInFlow?: boolean;
}) {
  const { t } = useI18n();
  const timeFormatPreference = useUIStore((state) => state.timeFormatPreference);
  const recordError = record.errorKey ? t(record.errorKey, record.errorParams) : record.error;

  return (
    <div className={cn('chat-message-column relative', isLastInFlow ? 'pb-8' : 'pb-3')} data-git-quick-push-record="true">
      <div className="flex flex-col gap-2">
        <div className="flex justify-end">
          <div
            className="max-w-[85%] rounded-2xl px-3 py-1.5 typography-ui-label text-foreground"
            style={{ backgroundColor: 'var(--interactive-selection)' }}
          >
            {t('gitView.quickPush.userMessage')}
          </div>
        </div>
        <div className="flex items-center gap-2">
          <img
            src="/maduoduo-logo-mark.svg"
            alt=""
            aria-hidden="true"
            className="size-6 shrink-0 rounded-full border border-[var(--interactive-border)]"
          />
          <span className="typography-ui-header font-semibold text-foreground">
            {t('gitView.quickPush.assistantName')}
          </span>
        </div>
        <article
          className="rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-2.5"
          aria-live="polite"
        >
          <div className="flex items-center gap-2">
            {record.stage === 'success' ? (
              <Icon name="checkbox-circle" className="size-4 shrink-0 text-[var(--status-success)]" />
            ) : record.stage === 'failed' ? (
              <Icon name="error-warning" className="size-4 shrink-0 text-[var(--status-error)]" />
            ) : record.stage === 'cancelled' ? (
              <Icon name="alert" className="size-4 shrink-0 text-[var(--status-warning)]" />
            ) : (
              <Icon name="information" className="size-4 shrink-0 text-muted-foreground" />
            )}
            <p className="min-w-0 truncate typography-meta text-muted-foreground">
              {t(record.statusKey, record.statusParams)}
            </p>
            {record.stage === 'cancelled' ? (
              <span className="shrink-0 rounded-full border border-[var(--interactive-border)] px-1.5 py-0.5 typography-micro text-muted-foreground">
                {t('gitView.quickPush.status.cancelled')}
              </span>
            ) : null}
          </div>
          {record.stage === 'cancelled' && record.steps && record.steps.length > 0 ? (
            <ul className="mt-1.5 flex flex-col gap-1">
              {record.steps.map((step) => (
                <li key={step.key} className="flex items-center gap-1.5 typography-micro text-muted-foreground">
                  {stepIcon(step.status)}
                  <span>{t(STEP_LABEL_KEYS[step.key])}</span>
                </li>
              ))}
            </ul>
          ) : null}
          {record.repoUrl || record.branch ? (
            <p className="mt-1 break-all typography-micro text-muted-foreground">
              {record.repoUrl}{record.repoUrl && record.branch ? ' · ' : ''}{record.branch}
            </p>
          ) : null}
          {recordError ? (
            <p className="mt-1 break-words typography-micro text-[var(--status-error)]">{recordError}</p>
          ) : null}
        </article>
        <div className="flex flex-wrap items-center gap-1.5">
          <span className="flex items-center gap-1 typography-micro text-muted-foreground">
            <Icon name="time" className="h-3.5 w-3.5" />
            <span>{formatTimestampForDisplay(record.createdAt, timeFormatPreference)}</span>
          </span>
        </div>
      </div>
    </div>
  );
});
