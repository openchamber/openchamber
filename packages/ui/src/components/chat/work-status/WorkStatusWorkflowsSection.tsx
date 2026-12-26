import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { useWorkflowAgentWait, useWorkflowRunAction, workflowAgentLook, workflowRunLook } from '@/components/chat/workflows/workflowRunPresentation';
import { isVSCodeRuntime } from '@/lib/desktop';
import { useI18n } from '@/lib/i18n';
import { canResumeWorkflowRun, groupWorkflowAgentsByPhase, isWorkflowRunOpen, type WorkflowAgent, type WorkflowRun } from '@/lib/workflows/model';
import { openWorkflowRunInPanel } from '@/lib/workflows/panel';
import { useSessionWorkflowRuns } from '@/lib/workflows/store';
import { shouldFoldRows, useListFold } from './listFold';
import { WorkStatusCollapsibleSection, WorkStatusFoldRow, WorkStatusRow, WorkStatusRowAction, WorkStatusValue } from './WorkStatusPrimitives';
import { useReportWorkStatusPresence } from './presenceContext';
import { useOpenChildSession } from './useOpenChildSession';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

type Props = {
  sessionId: string | null;
  directory: string | null;
};

const SECTION_ID = 'workflows';
const FINISHED_SHOWN = 1;

const StateGlyph: React.FC<{ icon: React.ComponentProps<typeof Icon>['name']; color?: string }> = ({ icon, color }) => (
  <span className="flex size-[0.8125rem] shrink-0 items-center justify-center">
    <Icon name={icon} className="size-3" style={color ? { color } : undefined} />
  </span>
);

const AgentStatusRow: React.FC<{ agent: WorkflowAgent; onOpen: (() => void) | undefined }> = ({ agent, onOpen }) => {
  const { t } = useI18n();
  const wait = useWorkflowAgentWait(agent.sessionId);
  const look = workflowAgentLook(agent.state, wait);
  return (
    <WorkStatusRow
      className="ps-8"
      leading={<StateGlyph icon={look.icon} color={look.color} />}
      label={agent.label}
      labelDir="auto"
      tooltip={agent.error ?? agent.preview}
      onClick={onOpen}
      ariaLabel={[t('chat.workStatus.workflow.openAgent', { name: agent.label }), t(look.labelKey)].join('. ')}
      value={wait || agent.state === 'failed' || agent.replayed ? (
        <WorkStatusValue tone={wait ? 'warning' : agent.state === 'failed' ? 'error' : 'muted'}>
          {wait || agent.state === 'failed' ? t(look.labelKey) : t('chat.workflow.agent.reused')}
        </WorkStatusValue>
      ) : null}
    />
  );
};

const runProgress = (run: WorkflowRun): string | null => {
  const phase = groupWorkflowAgentsByPhase(run).find((group) => group.title === run.currentPhase && group.agents.length > 0);
  if (!phase) return null;
  return `${phase.title ?? ''} ${phase.done}/${phase.agents.length}`.trim();
};

export const WorkStatusWorkflowsSection: React.FC<Props> = ({ sessionId, directory }) => {
  const { t } = useI18n();
  const runs = useSessionWorkflowRuns(sessionId);
  const openChildSession = useOpenChildSession(directory);
  const { pendingOf, act } = useWorkflowRunAction();
  const panelAvailable = !isVSCodeRuntime();
  const [toggled, setToggled] = React.useState<ReadonlySet<string>>(() => new Set());

  const [foldOpen, toggleFold] = useListFold(sessionId);

  useReportWorkStatusPresence('workflows', runs.length > 0);
  if (runs.length === 0) return null;

  const newestFirst = runs.slice().reverse();
  const open = newestFirst.filter(isWorkflowRunOpen);
  const ordered = [...open, ...newestFirst.filter((run) => !isWorkflowRunOpen(run))];
  const openRuns = open.length;
  const limit = openRuns + FINISHED_SHOWN;
  const folds = shouldFoldRows(ordered.length, limit);
  const shown = folds && !foldOpen ? ordered.slice(0, limit) : ordered;
  const foldRow = folds ? (
    <WorkStatusFoldRow
      open={foldOpen}
      onToggle={toggleFold}
      label={t('chat.workStatus.list.earlier', { count: ordered.length - limit })}
    />
  ) : null;

  if (panelAvailable && sessionId && directory) {
    return (
      <WorkStatusCollapsibleSection
        id={SECTION_ID}
        title={t('chat.workStatus.section.workflows')}
        icon="flow-chart"
        defaultExpanded
        summary={openRuns > 0 ? `${openRuns}/${runs.length}` : runs.length}
      >
        <ScrollableOverlay outerClassName="max-h-72" disableHorizontal>
          {shown.map((run) => {
            const look = workflowRunLook(run.state);
            const sending = pendingOf(run.id);
            const progress = run.state === 'running' ? runProgress(run) : null;
            return (
              <WorkStatusRow
                key={run.id}
                leading={<StateGlyph icon={look.icon} color={look.color} />}
                label={run.name}
                labelDir="auto"
                tooltip={run.error ?? run.description}
                 onClick={() => void openWorkflowRunInPanel(directory, sessionId, run.id)}
                ariaLabel={[t('chat.workStatus.workflow.openRun', { name: run.name }), t(look.labelKey)].join('. ')}
                value={run.state === 'awaiting-approval' ? (
                  <>
                    <WorkStatusRowAction tone="info" disabled={sending !== null} pending={sending === 'approve'} onClick={() => act(run, 'approve')}>{t('chat.workflow.action.run')}</WorkStatusRowAction>
                    <WorkStatusRowAction disabled={sending !== null} pending={sending === 'decline'} onClick={() => act(run, 'decline')}>{t('chat.workflow.action.decline')}</WorkStatusRowAction>
                  </>
                ) : canResumeWorkflowRun(run) ? (
                  <WorkStatusRowAction disabled={sending !== null} pending={sending === 'resume'} onClick={() => act(run, 'resume')}>{t('chat.workflow.action.resume')}</WorkStatusRowAction>
                ) : run.state === 'waiting' ? (
                  <WorkStatusValue tone="warning">{t(look.labelKey)}</WorkStatusValue>
                ) : progress ? (
                  <WorkStatusValue tone="muted">{progress}</WorkStatusValue>
                ) : null}
              />
            );
          })}
        </ScrollableOverlay>
        {foldRow}
      </WorkStatusCollapsibleSection>
    );
  }

  const toggle = (runId: string) => setToggled((current) => {
    const next = new Set(current);
    if (next.has(runId)) next.delete(runId);
    else next.add(runId);
    return next;
  });

  const runAction = (run: WorkflowRun): React.ReactNode => {
    const sending = pendingOf(run.id);
    if (run.state === 'awaiting-approval') {
      return (
        <>
          <WorkStatusRowAction tone="info" disabled={sending !== null} pending={sending === 'approve'} onClick={() => act(run, 'approve')}>{t('chat.workflow.action.run')}</WorkStatusRowAction>
          <WorkStatusRowAction disabled={sending !== null} pending={sending === 'decline'} onClick={() => act(run, 'decline')}>{t('chat.workflow.action.decline')}</WorkStatusRowAction>
        </>
      );
    }
    if (run.state === 'running' || run.state === 'waiting') {
      return <WorkStatusRowAction disabled={sending !== null} pending={sending === 'stop'} onClick={() => act(run, 'stop')}>{t('chat.workflow.action.stop')}</WorkStatusRowAction>;
    }
    if (canResumeWorkflowRun(run)) {
      return <WorkStatusRowAction disabled={sending !== null} pending={sending === 'resume'} onClick={() => act(run, 'resume')}>{t('chat.workflow.action.resume')}</WorkStatusRowAction>;
    }
    return null;
  };

  return (
    <WorkStatusCollapsibleSection
      id={SECTION_ID}
      title={t('chat.workStatus.section.workflows')}
      icon="flow-chart"
      defaultExpanded
      summary={openRuns > 0 ? `${openRuns}/${runs.length}` : runs.length}
    >
      <ScrollableOverlay outerClassName="max-h-72" disableHorizontal>
        {shown.map((run) => {
          const look = workflowRunLook(run.state);
          const expanded = isWorkflowRunOpen(run) !== toggled.has(run.id);
          return (
            <React.Fragment key={run.id}>
              <WorkStatusRow
                leading={<StateGlyph icon={look.icon} color={look.color} />}
                label={run.name}
                labelDir="auto"
                tooltip={run.error ?? run.description}
                onClick={() => toggle(run.id)}
                ariaLabel={[run.name, t(look.labelKey)].join('. ')}
                value={runAction(run)}
              />
              {expanded ? groupWorkflowAgentsByPhase(run).map((phase) => (
                <React.Fragment key={phase.title ?? ''}>
                  <WorkStatusRow
                    className="ps-5"
                    label={phase.title ?? t('chat.workflow.phase.unphased')}
                    labelDir={phase.title ? 'auto' : undefined}
                    value={phase.agents.length > 0 ? (
                      <WorkStatusValue tone="muted">{`${phase.done}/${phase.agents.length}`}</WorkStatusValue>
                    ) : null}
                  />
                  {phase.agents.map((agent) => {
                    const sessionOf = agent.sessionId;
                    return <AgentStatusRow key={agent.key} agent={agent} onOpen={sessionOf ? () => openChildSession(sessionOf, agent.label, agent.directory) : undefined} />;
                  })}
                </React.Fragment>
              )) : null}
            </React.Fragment>
          );
        })}
      </ScrollableOverlay>
      {foldRow}
    </WorkStatusCollapsibleSection>
  );
};
