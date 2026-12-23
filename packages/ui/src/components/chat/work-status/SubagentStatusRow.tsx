import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { SessionActivityDuration } from '@/components/session/SessionActivityDuration';
import { formatSessionActivityDuration } from '@/components/session/sessionActivityDurationFormat';
import { useI18n } from '@/lib/i18n';
import { agentLabelById } from '@/lib/agentLabel';
import { selectConfigAgentsForDirectory, useConfigStore } from '@/stores/useConfigStore';
import { useHasSessionActivityDuration } from '@/sync/session-activity-timing';
import { sessionReadDirectory } from '@/sync/session-read-directory';
import { WorkStatusRow, WorkStatusValue } from './WorkStatusPrimitives';
import { formatCost } from './subagentCost';
import { SubagentActivityText, SubagentContextValue } from './SubagentLive';
import { formatTelemetryTokens } from './telemetry';
import { subagentElapsedMs, subagentRowLook, type SubagentRow } from './useSubagentRows';

const RunningDuration: React.FC<{ sessionId: string }> = ({ sessionId }) => {
  const hasDuration = useHasSessionActivityDuration(sessionId, true);
  return hasDuration ? <SessionActivityDuration sessionId={sessionId} running className="text-[0.6875rem] leading-4" /> : null;
};

const useRowAgentLabel = (row: SubagentRow) => {
  const { t } = useI18n();
  const directory = sessionReadDirectory(row.child.id, row.child.directory);
  const agents = useConfigStore((state) => selectConfigAgentsForDirectory(state, directory));
  return row.agent ? agentLabelById(agents, row.agent, t) : undefined;
};

const SubagentIdentity: React.FC<{ row: SubagentRow }> = ({ row }) => {
  const agent = useRowAgentLabel(row);
  return (
    <span dir="auto" className="oc-ui-start-align flex min-w-0 flex-1 items-baseline whitespace-nowrap">
      {agent ? <span className="max-w-full shrink-0 truncate">{agent}</span> : null}
      {row.modelName ? (
        <span className="min-w-0 truncate">
          {agent ? <span className="whitespace-pre">{' · '}</span> : null}
          {row.modelName}
          {row.effort ? <span className="whitespace-pre opacity-60">{' / '}{row.effort}</span> : null}
        </span>
      ) : null}
    </span>
  );
};

const useRowIdentity = (row: SubagentRow) => {
  const agent = useRowAgentLabel(row);
  return [agent, [row.modelName, row.effort].filter(Boolean).join(' / ')].filter(Boolean).join(' · ');
};

const RowDetail: React.FC<{ row: SubagentRow; directory: string | null; showActivity: boolean }> = ({ row, directory, showActivity }) => {
  const { t } = useI18n();
  const identity = useRowIdentity(row);
  if (row.busy && !row.waitingOnBackground && !row.blocked && !row.asked) {
    return (
      <span dir="auto" className="oc-ui-start-align block truncate">
        <SubagentActivityText childId={row.child.id} directory={sessionReadDirectory(row.child.id, row.child.directory) || directory} identity={identity} quiet={<SubagentIdentity row={row} />} alertsOnly={!showActivity} />
      </span>
    );
  }
  return (
    <span className="flex min-w-0 items-baseline gap-2">
      <SubagentIdentity row={row} />
      {row.finished ? (
        <span dir="auto" className="shrink-0 tabular-nums">{formatSessionActivityDuration(subagentElapsedMs(row.child), t)}</span>
      ) : null}
    </span>
  );
};

export const SubagentStatusRow: React.FC<{
  row: SubagentRow;
  directory: string | null;
  onClick?: () => void;
  ariaLabel: string;
  expanded?: boolean;
  showActivity?: boolean;
}> = React.memo(({ row, directory, onClick, ariaLabel, expanded, showActivity = false }) => {
  const { t } = useI18n();
  const { child, blocked, asked, busy } = row;
  const identity = useRowIdentity(row);
  const label = child.title?.trim() || t('chat.workStatus.subagent.untitled');
  const look = subagentRowLook(row);
  const report = row.finished ? row.reportLine : null;
  return (
    <WorkStatusRow
      onClick={onClick}
      ariaLabel={[ariaLabel, look.labelKey ? t(look.labelKey) : ''].filter(Boolean).join('. ')}
      expanded={expanded}
      className={row.detached ? 'opacity-50' : undefined}
      leading={(
        <span className="flex size-[0.8125rem] shrink-0 items-center justify-center">
          <Icon name={look.icon} className="size-3" style={look.color ? { color: look.color } : undefined} />
        </span>
      )}
      label={<span className={row.finished ? 'oc-title-rest' : 'text-foreground'}>{label}</span>}
      labelDir="auto"
      detail={busy || identity || row.finished ? <RowDetail row={row} directory={directory} showActivity={showActivity} /> : undefined}
      tooltip={report || identity ? (
        <span className="flex flex-col gap-0.5">
          {identity ? <span>{identity}</span> : null}
          {report ? <span dir="auto">{report}</span> : null}
        </span>
      ) : undefined}
      value={(
        <>
          {blocked ? (
            <WorkStatusValue tone="warning">{t('chat.workStatus.subagent.needsPermission')}</WorkStatusValue>
          ) : asked ? (
            <WorkStatusValue tone="warning">{t('chat.workStatus.subagent.askedQuestion')}</WorkStatusValue>
          ) : busy ? <RunningDuration sessionId={child.id} /> : null}
          {busy || blocked || asked ? <SubagentContextValue child={child} directory={directory} /> : null}
          {row.tokens > 0 ? <span dir="ltr" className="text-[0.6875rem] leading-4 text-muted-foreground">{formatTelemetryTokens(row.tokens)}</span> : null}
          {row.cost > 0 ? <span dir="ltr" className="text-[0.6875rem] leading-4 text-muted-foreground">{formatCost(row.cost)}</span> : null}
        </>
      )}
    />
  );
});
