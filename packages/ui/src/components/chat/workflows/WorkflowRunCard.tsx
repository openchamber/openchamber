import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button, ButtonFeedback } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { canResumeWorkflowRun, groupWorkflowAgentsByPhase, type WorkflowPlannedPhase, type WorkflowRun } from '@/lib/workflows/model';
import { openWorkflowRunInPanel } from '@/lib/workflows/panel';
import { useWorkflowRunsStore, useWorkflowRun } from '@/lib/workflows/store';
import { findSessionModelKey } from '@/lib/routing/contextWindowLimits';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { WorkflowQuestionBlock } from './WorkflowQuestionBlock';
import { resumeTooltipKey, shortModel, useWorkflowRunAction, workflowRunLook } from './workflowRunPresentation';

export const WorkflowRunCard: React.FC<{ sessionId: string; runId: string }> = ({ sessionId, runId }) => {
  const { t } = useI18n();
  const run = useWorkflowRun(sessionId, runId);
  const status = useWorkflowRunsStore((state) => state.bySession[sessionId]?.status);
  const available = useUIStore((state) => state.agentWorkflowFeatureAvailable);
  const shown = useUIStore(selectWorkflowsShown);

  if (!shown) {
    return (
      <div className="my-2 oc-tile rounded-xl px-3 py-2.5 text-sm text-muted-foreground">
        {t(available ? 'chat.workflow.turnedOff' : 'chat.workflow.unavailable')}
      </div>
    );
  }
  if (!run) {
    return (
      <div className="my-2 oc-tile rounded-xl px-3 py-2.5 text-sm text-muted-foreground">
        {status === 'ready'
          ? t('chat.workflow.unavailable')
          : status === 'error'
            ? t('chat.workflow.loadFailed')
            : <>{t('chat.workflow.loading')}<BusyDots /></>}
      </div>
    );
  }
  return <WorkflowRunCardBody run={run} />;
};

const PlannedModels: React.FC<{ plan: WorkflowPlannedPhase; sessionId: string | null }> = ({ plan, sessionId }) => {
  const { t } = useI18n();
  const sessionModel = useGlobalSessionsStore((state) => (sessionId ? findSessionModelKey(state.entityById.get(sessionId)) : null));
  const describe = (name: (model: string) => string) => [
    ...plan.models.map(name),
    ...(plan.sessionModel ? [sessionModel ? t('chat.workflow.plan.sessionModel', { model: name(sessionModel) }) : t('chat.workflow.plan.sessionModelUnnamed')] : []),
    ...(plan.scriptModel ? [t('chat.workflow.plan.scriptModel')] : []),
  ].join(', ');
  return (
    <span className="flex min-w-0 max-w-[65%] shrink-0 gap-1.5 text-muted-foreground">
      <span className="min-w-0 truncate" dir="auto" title={describe((model) => model)}>{describe(shortModel)}</span>
      {plan.agents !== null ? <span className="shrink-0 tabular-nums" dir="ltr">×{plan.agents}</span> : null}
    </span>
  );
};

const WorkflowRunCardBody: React.FC<{ run: WorkflowRun }> = ({ run }) => {
  const { t } = useI18n();
  const { pendingOf, act } = useWorkflowRunAction();
  const look = workflowRunLook(run.state);
  const phases = React.useMemo(() => {
    const listed = groupWorkflowAgentsByPhase(run).map(({ title, agents, done }) => ({
      title, agents, done, plan: run.plan?.find((entry) => entry.phase === title),
    }));
    const unlisted = run.plan?.filter((entry) => !listed.some(({ title }) => title === entry.phase)) ?? [];
    return [...listed, ...unlisted.map((plan) => ({ title: plan.phase, agents: [], done: 0, plan }))];
  }, [run]);
  const sending = pendingOf(run.id);
  const busy = sending !== null;
  const panelAvailable = !isVSCodeRuntime();
  const scriptIcon = run.savedName ? 'file-list-2' : 'code-sslash';
  const scriptSource = t(run.savedName ? 'workflows.panel.script.savedFile' : 'workflows.panel.script.notSaved');
  const openInPanel = (view?: 'script') => void openWorkflowRunInPanel(run.directory, run.parentSessionId ?? `directory:${run.directory}`, run.id, view);

  return (
    <div data-component="workflow-run" className="my-2 oc-tile rounded-xl px-3 py-2.5">
      <div className="flex min-w-0 items-center gap-2">
        <Icon name="flow-chart" className="size-4 shrink-0 text-muted-foreground" />
        {panelAvailable ? (
          <Tooltip>
            <TooltipTrigger asChild>
              <button
                type="button"
                onClick={() => openInPanel()}
                aria-label={t('chat.workStatus.workflow.openRun', { name: run.name })}
                className="min-w-0 truncate text-start typography-ui-label text-foreground/80 hover:text-foreground"
                dir="auto"
              >
                {run.name}
              </button>
            </TooltipTrigger>
            <TooltipContent sideOffset={6}>{t('chat.workStatus.workflow.openRun', { name: run.name })}</TooltipContent>
          </Tooltip>
        ) : (
          <span className="min-w-0 truncate typography-ui-label text-foreground" dir="auto">{run.name}</span>
        )}
        <span className="ms-auto flex shrink-0 items-center gap-1 text-xs" style={look.color ? { color: look.color } : undefined}>
          <Icon name={look.icon} className="size-3.5" />
          {t(look.labelKey)}
        </span>
      </div>
      <p dir="auto" className="mt-1 text-sm text-muted-foreground">{run.description}</p>

      {phases.length > 0 ? (
        <ol className="mt-2 flex flex-col gap-0.5">
          {phases.map((phase) => (
            <li key={phase.title ?? ''} className="flex min-w-0 items-center gap-2 text-[0.8125rem]">
              <span dir={phase.title ? 'auto' : undefined} className="min-w-0 flex-1 truncate oc-ui-start-align text-foreground">{phase.title ?? t('chat.workflow.phase.unphased')}</span>
              {phase.agents.length > 0 ? (
                <span className="shrink-0 tabular-nums text-muted-foreground" dir="auto">
                  {phase.done}/{phase.agents.length}
                </span>
              ) : phase.plan ? <PlannedModels plan={phase.plan} sessionId={run.parentSessionId} /> : null}
            </li>
          ))}
        </ol>
      ) : null}

      <WorkflowQuestionBlock run={run} />

      {run.error && (run.state === 'failed' || run.state === 'stopped') ? (
        <p dir="auto" className="mt-2 text-[0.8125rem]" style={{ color: run.state === 'failed' ? 'var(--status-error)' : undefined }}>
          {run.error}
        </p>
      ) : null}

      {run.state === 'awaiting-approval' ? (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          <ButtonTooltip label={t('contextTooltips.workspace.workflow.approve')} className="shrink-0">
            <Button type="button" size="sm" disabled={busy} aria-busy={sending === 'approve'} onClick={() => act(run, 'approve')}>
              <ButtonFeedback state={sending === 'approve' ? 'pending' : null}>
                <Icon name="play" className="size-3.5" />
                {t('chat.workflow.action.run')}
              </ButtonFeedback>
            </Button>
          </ButtonTooltip>
          <ButtonTooltip label={t('contextTooltips.workspace.workflow.decline')} className="shrink-0">
            <Button type="button" size="sm" variant="outline" disabled={busy} aria-busy={sending === 'decline'} onClick={() => act(run, 'decline')}>
              <ButtonFeedback state={sending === 'decline' ? 'pending' : null}>
                {t('chat.workflow.action.decline')}
              </ButtonFeedback>
            </Button>
          </ButtonTooltip>
          {panelAvailable ? (
            <ButtonTooltip label={t('contextTooltips.workspace.workflow.view.script')} className="shrink-0">
              <Button type="button" size="sm" variant="ghost" onClick={() => openInPanel('script')}>
                <Icon name={scriptIcon} className="size-3.5" />
                {scriptSource}
              </Button>
            </ButtonTooltip>
          ) : (
            <span className="flex items-center gap-1.5 text-[0.8125rem] text-muted-foreground">
              <Icon name={scriptIcon} className="size-3.5" />
              {scriptSource}
            </span>
          )}
        </div>
      ) : run.state === 'running' || run.state === 'waiting' ? (
        <div className="mt-3 flex items-center gap-2">
          <ButtonTooltip label={t('contextTooltips.workspace.workflow.stop')} className="shrink-0">
            <Button type="button" size="sm" variant="outline" disabled={busy} aria-busy={sending === 'stop'} onClick={() => act(run, 'stop')}>
              <ButtonFeedback state={sending === 'stop' ? 'pending' : null}>
                <Icon name="stop" className="size-3.5" />
                {t('chat.workflow.action.stop')}
              </ButtonFeedback>
            </Button>
          </ButtonTooltip>
        </div>
      ) : canResumeWorkflowRun(run) ? (
        <div className="mt-3 flex items-center gap-2">
          <ButtonTooltip label={t(resumeTooltipKey(run))} className="shrink-0">
            <Button type="button" size="sm" variant="outline" disabled={busy} aria-busy={sending === 'resume'} onClick={() => act(run, 'resume')}>
              <ButtonFeedback state={sending === 'resume' ? 'pending' : null}>
                <Icon name="restart" className="size-3.5" />
                {t('chat.workflow.action.resume')}
              </ButtonFeedback>
            </Button>
          </ButtonTooltip>
        </div>
      ) : null}
    </div>
  );
};
