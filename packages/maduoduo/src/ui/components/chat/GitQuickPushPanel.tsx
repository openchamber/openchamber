import React from 'react';

import { Button } from '@/components/ui/button';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import { useGitConflictStore } from '@maduoduo/ui/stores/useGitConflictStore';
import { useUIStore } from '@/stores/useUIStore';
import { useMobileAppActions } from '@/apps/mobileAppContext';
import {
  QUICK_PUSH_SUCCESS_AUTO_DISMISS_MS,
  shouldShowQuickPushCard,
  useGitQuickPushStore,
  type GitQuickPushStage,
  type GitQuickPushStepStatus,
} from '@maduoduo/ui/stores/useGitQuickPushStore';
import { runGitQuickPush } from '@maduoduo/ui/git/quick-push/controller';

const RUNNING_STAGES: GitQuickPushStage[] = ['checking', 'committing', 'syncing', 'pushing'];

const stepIcon = (status: GitQuickPushStepStatus) => {
  if (status === 'done') return <Icon name="checkbox-circle" className="size-3.5 text-[var(--status-success)]" />;
  if (status === 'failed') return <Icon name="close-circle" className="size-3.5 text-[var(--status-error)]" />;
  if (status === 'running') return <Icon name="loader-4" className="size-3.5 animate-spin text-muted-foreground" />;
  if (status === 'skipped') return <Icon name="subtract" className="size-3.5 text-muted-foreground" />;
  return <Icon name="checkbox-blank-circle-fill" className="size-3.5 text-muted-foreground/40" />;
};

interface GitQuickPushPanelProps {
  sessionId: string | null;
  directory: string | null;
}

export const GitQuickPushPanel: React.FC<GitQuickPushPanelProps> = ({ sessionId, directory }) => {
  const { t } = useI18n();
  const task = useGitQuickPushStore((state) => (sessionId ? state.tasks[sessionId] : undefined));
  const clearTask = useGitQuickPushStore((state) => state.clearTask);
  const openConflictManager = useGitConflictStore((state) => state.openManager);
  const openContextSurface = useUIStore((state) => state.openContextSurface);
  const mobile = useMobileAppActions();
  const [autoDismissed, setAutoDismissed] = React.useState(false);

  React.useEffect(() => {
    if (task?.stage !== 'success') {
      setAutoDismissed(false);
      return;
    }
    const timer = window.setTimeout(() => setAutoDismissed(true), QUICK_PUSH_SUCCESS_AUTO_DISMISS_MS);
    return () => window.clearTimeout(timer);
  }, [task?.stage, task?.id]);

  React.useEffect(() => {
    if (!sessionId || !task) return;
    if (task.stage !== 'success' && task.stage !== 'failed' && task.stage !== 'noop') return;
    window.dispatchEvent(new CustomEvent('openchamber:chat-force-scroll-bottom', {
      detail: { sessionId },
    }));
  }, [sessionId, task]);

  if (!sessionId || !task) return null;
  if (!directory || task.directory !== directory) return null;
  if (!shouldShowQuickPushCard(task.stage, autoDismissed)) return null;

  const running = RUNNING_STAGES.includes(task.stage);
  const reconciling = task.stage === 'reconciling';
  const closable = !running && !reconciling;
  const statusText = t(task.statusKey, task.statusParams);
  const errorText = task.errorKey ? t(task.errorKey, task.errorParams) : task.error;

  const stepLabels: Record<string, string> = {
    check: t('gitView.quickPush.steps.check'),
    commit: t('gitView.quickPush.steps.commit'),
    sync: t('gitView.quickPush.steps.sync'),
    push: t('gitView.quickPush.steps.push'),
  };

  const retry = () => {
    void runGitQuickPush({ directory, sessionId });
  };

  const openGitPanel = () => {
    if (!directory) return;
    if (mobile) {
      mobile.openChanges();
      return;
    }
    openContextSurface(directory, 'git');
  };

  return (
    <div className="mb-2 flex flex-col gap-2" data-git-quick-push-panel="true">
      <div className="flex justify-end">
        <div
          className="max-w-[85%] rounded-2xl px-3 py-1.5 typography-ui-label text-foreground"
          style={{ backgroundColor: 'var(--interactive-selection)' }}
        >
          {t('gitView.quickPush.userMessage')}
        </div>
      </div>

      <article
        className="rounded-xl border border-[var(--interactive-border)] bg-[var(--surface-elevated)] px-3 py-2.5"
        aria-live="polite"
      >
        <div className="flex items-start justify-between gap-2">
          <div className="flex min-w-0 items-center gap-2">
            {running || reconciling ? (
              <Icon name="loader-4" className="size-4 shrink-0 animate-spin text-muted-foreground" />
            ) : task.stage === 'success' ? (
              <Icon name="checkbox-circle" className="size-4 shrink-0 text-[var(--status-success)]" />
            ) : task.stage === 'conflict' || task.stage === 'blocked' ? (
              <Icon name="alert" className="size-4 shrink-0 text-[var(--status-warning)]" />
            ) : task.stage === 'failed' ? (
              <Icon name="error-warning" className="size-4 shrink-0 text-[var(--status-error)]" />
            ) : (
              <Icon name="information" className="size-4 shrink-0 text-muted-foreground" />
            )}
            <h3 className="min-w-0 truncate typography-ui-label font-medium text-foreground">
              {t('gitView.quickPush.title')}
            </h3>
          </div>
          {closable ? (
            <Button
              variant="ghost"
              size="icon"
              className="size-6 shrink-0"
              onClick={() => clearTask(sessionId)}
              aria-label={t('gitView.quickPush.dismiss')}
            >
              <Icon name="close" className="size-3.5" />
            </Button>
          ) : null}
        </div>

        <p className="mt-1 typography-meta text-muted-foreground">{statusText}</p>

        {task.repoUrl || task.branch ? (
          <p className="mt-1 break-all typography-micro text-muted-foreground">
            {task.repoUrl}{task.repoUrl && task.branch ? ' · ' : ''}{task.branch}
          </p>
        ) : null}

        {task.steps.some((step) => step.status !== 'pending') ? (
          <ul className="mt-2 space-y-1">
            {task.steps.map((step) => (
              <li key={step.key} className="flex items-center gap-1.5 typography-micro text-muted-foreground">
                {stepIcon(step.status)}
                <span className={cn(step.status === 'done' && 'text-foreground')}>{stepLabels[step.key]}</span>
              </li>
            ))}
          </ul>
        ) : null}

        {errorText ? (
          <p className="mt-2 break-words typography-micro text-[var(--status-error)]">{errorText}</p>
        ) : null}

        {task.stage === 'conflict' ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="default" size="sm" onClick={() => openConflictManager({ directory, sessionId })}>
              {t('gitView.quickPush.resolveConflict')}
            </Button>
          </div>
        ) : null}

        {task.stage === 'ready-to-continue' ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="default" size="sm" onClick={retry}>
              {t('gitView.quickPush.continuePush')}
            </Button>
          </div>
        ) : null}

        {task.stage === 'failed' ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={retry}>
              {t('gitView.quickPush.retry')}
            </Button>
          </div>
        ) : null}

        {task.stage === 'success' || task.stage === 'blocked' ? (
          <div className="mt-2.5 flex flex-wrap gap-2">
            <Button variant="outline" size="sm" onClick={openGitPanel}>
              {t('gitView.quickPush.openGitPanel')}
            </Button>
          </div>
        ) : null}
      </article>
    </div>
  );
};
