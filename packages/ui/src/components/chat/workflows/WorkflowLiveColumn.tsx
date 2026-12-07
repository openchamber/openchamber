import React from 'react';

import { SubagentActivityText } from '@/components/chat/work-status/SubagentLive';
import { formatTelemetryDuration, formatTelemetryTokens } from '@/components/chat/work-status/telemetry';
import { useOpenChildSession } from '@/components/chat/work-status/useOpenChildSession';
import { Icon } from '@/components/icon/Icon';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useDurationTickerNow } from '@/hooks/useDurationTicker';
import { useI18n } from '@/lib/i18n';
import { workflowAgentTokens, type WorkflowAgent, type WorkflowRun } from '@/lib/workflows/model';
import { useAgentSessionHistory } from '@/lib/workflows/runDetail';
import { WorkflowAgentPlace } from './WorkflowAgentPlace';
import { AgentDetails } from './WorkflowAgentsView';
import { useWorkflowAgentTrail } from './workflowAgentTrail';
import { useWorkflowAgentModel, useWorkflowAgentWait, workflowAgentLook } from './workflowRunPresentation';

const BOARD_CALLS = 2;
const DETAIL_CALLS = 8;

const AgentClock: React.FC<{ agent: WorkflowAgent }> = ({ agent }) => {
  const now = useDurationTickerNow(agent.startedAt !== undefined && agent.endedAt === undefined);
  if (agent.startedAt === undefined || agent.replayed) return null;
  return <span className="shrink-0 tabular-nums typography-micro text-muted-foreground" dir="auto">{formatTelemetryDuration((agent.endedAt ?? now) - agent.startedAt)}</span>;
};

const TrailCalls: React.FC<{ calls: { text: string; running: boolean }[] }> = ({ calls }) => (
  <ol className="flex min-w-0 flex-col">
    {calls.map((call, index) => (
      <li key={`${index}:${call.text}`} className="flex h-6 min-w-0 items-center gap-1.5 typography-micro">
        <Icon
          name={call.running ? 'record-circle' : 'check'}
          className="size-3 shrink-0 text-muted-foreground"
          style={call.running ? { color: 'var(--status-info)' } : undefined}
        />
        <span className="min-w-0 truncate text-foreground" dir="auto" title={call.text}>{call.text}</span>
      </li>
    ))}
  </ol>
);

const AgentLane: React.FC<{ run: WorkflowRun; agent: WorkflowAgent; onSelect: () => void; onAnswer: (() => void) | null }> = ({ run, agent, onSelect, onAnswer }) => {
  const { t } = useI18n();
  const agentDirectory = agent.directory ?? run.directory;
  const trail = useWorkflowAgentTrail(agent.sessionId, agentDirectory, BOARD_CALLS, false);
  const wait = useWorkflowAgentWait(agent.sessionId);
  const look = workflowAgentLook(agent.state, wait);
  const answer = wait ? onAnswer : null;
  return (
    <button
      type="button"
      onClick={answer ?? onSelect}
      title={answer ? t('workflows.panel.agent.answerInSession') : undefined}
      className="oc-tile oc-tile-hover flex w-full min-w-0 flex-col gap-1 rounded-lg px-3 py-2 text-start"
    >
      <span className="flex w-full min-w-0 items-center gap-2">
        <Icon name={look.icon} className="size-3.5 shrink-0" style={look.color ? { color: look.color } : undefined} />
        <span className="min-w-0 flex-1 truncate typography-meta font-medium text-foreground" dir="auto">{agent.label}</span>
        <WorkflowAgentPlace agent={agent} />
        {wait ? <span className="shrink-0 whitespace-nowrap typography-micro" style={{ color: look.color }}>{t(look.labelKey)}</span> : <AgentClock agent={agent} />}
      </span>
      {agent.sessionId ? (
        <span className="w-full truncate typography-micro text-muted-foreground" dir="auto">
          <SubagentActivityText childId={agent.sessionId} directory={agentDirectory} identity="" />
        </span>
      ) : null}
      {trail.calls.length > 0 ? <span className="w-full"><TrailCalls calls={trail.calls} /></span> : null}
    </button>
  );
};

const AgentFocus: React.FC<{ run: WorkflowRun; agent: WorkflowAgent; directory: string | null; onBack: () => void }> = ({ run, agent, directory, onBack }) => {
  const { t } = useI18n();
  const openChildSession = useOpenChildSession(directory);
  const agentDirectory = agent.directory ?? run.directory;
  const trail = useWorkflowAgentTrail(agent.sessionId, agentDirectory, DETAIL_CALLS, true);
  const wait = useWorkflowAgentWait(agent.sessionId);
  const look = workflowAgentLook(agent.state, wait);
  const model = useWorkflowAgentModel(agent, run.directory);
  const tokens = workflowAgentTokens(agent);
  const sessionId = agent.sessionId;
  useAgentSessionHistory(sessionId, agentDirectory);
  const facts = [agent.phase, model?.slice(model.indexOf('/') + 1), tokens !== null && !agent.replayed ? t('workflows.panel.summary.tokens', { tokens: formatTelemetryTokens(tokens) }) : null].filter(Boolean);
  return (
    <div className="flex flex-col gap-3">
      <button type="button" onClick={onBack} className="flex items-center gap-1 self-start typography-micro text-muted-foreground hover:text-foreground">
        <Icon name="arrow-left" className="size-3.5" />
        {t('workflows.panel.live.back')}
      </button>
      <div className="flex min-w-0 flex-col gap-0.5">
        <div className="flex min-w-0 items-center gap-2">
          <Icon name={look.icon} className="size-3.5 shrink-0" style={look.color ? { color: look.color } : undefined} aria-label={t(look.labelKey)} />
          <span className="min-w-0 flex-1 truncate typography-ui-label font-medium text-foreground" dir="auto">{agent.label}</span>
          <WorkflowAgentPlace agent={agent} />
          {wait ? <span className="shrink-0 whitespace-nowrap typography-micro" style={{ color: look.color }}>{t(look.labelKey)}</span> : <AgentClock agent={agent} />}
        </div>
        {facts.length > 0 ? <span className="truncate ps-5.5 typography-micro text-muted-foreground" dir="auto">{facts.join(' · ')}</span> : null}
      </div>
      {trail.calls.length > 0 ? (
        <section>
          <h4 className="mb-1 typography-micro font-medium text-muted-foreground">{t('workflows.panel.live.doing')}</h4>
          <div className="oc-tile rounded-lg px-2.5 py-1"><TrailCalls calls={trail.calls} /></div>
        </section>
      ) : null}
      {trail.text ? (
        <section>
          <h4 className="mb-1 typography-micro font-medium text-muted-foreground">{t('workflows.panel.live.wrote')}</h4>
          <p className="whitespace-pre-wrap break-words typography-meta text-foreground/90" dir="auto">{trail.text}</p>
        </section>
      ) : null}
      <AgentDetails run={run} agent={agent} inset={false} onOpenSession={sessionId ? () => openChildSession(sessionId, agent.label, agentDirectory) : null} />
    </div>
  );
};

export const WorkflowLiveColumn: React.FC<{
  run: WorkflowRun;
  directory: string | null;
  selected: string | null;
  onSelect: (key: string | null) => void;
}> = ({ run, directory, selected, onSelect }) => {
  const { t } = useI18n();
  const openChildSession = useOpenChildSession(directory);
  const picked = selected ? run.agents.find((agent) => agent.key === selected) ?? null : null;
  const working = run.agents.filter((agent) => agent.state === 'running');
  return (
    <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-3 py-3" disableHorizontal>
      {picked ? (
        <AgentFocus key={picked.key} run={run} agent={picked} directory={directory} onBack={() => onSelect(null)} />
      ) : (
        <div className="flex flex-col gap-2">
          <div className="flex items-center gap-2">
            <h3 className="typography-ui-label font-medium text-foreground">{t('workflows.panel.live.title')}</h3>
            <span className="tabular-nums typography-micro text-muted-foreground" dir="auto">{t('workflows.panel.live.count', { count: working.length, total: run.agents.length })}</span>
          </div>
          {working.length === 0 ? <p className="typography-meta text-muted-foreground">{t('workflows.panel.live.none')}</p> : null}
          {working.map((agent) => {
            const sessionId = agent.sessionId;
            return (
              <AgentLane
                key={agent.key}
                run={run}
                agent={agent}
                onSelect={() => onSelect(agent.key)}
                onAnswer={sessionId ? () => openChildSession(sessionId, agent.label, agent.directory ?? run.directory) : null}
              />
            );
          })}
          {working.length > 0 ? <p className="mt-1 typography-micro text-muted-foreground">{t('workflows.panel.live.hint')}</p> : null}
        </div>
      )}
    </ScrollableOverlay>
  );
};
