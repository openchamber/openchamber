import React from 'react';
import { useVirtualizer } from '@tanstack/react-virtual';
import { Icon } from '@/components/icon/Icon';
import { useI18n } from '@/lib/i18n';
import { useUIStore } from '@/stores/useUIStore';
import { isVSCodeRuntime } from '@/lib/desktop';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { Button } from '@/components/ui/button';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { openSubagentsPanel } from '@/components/chat/subagents/panel';
import { useLeadView } from '@/hooks/useLeadView';
import { useSubagentExpansion } from '@/hooks/useSubagentExpansion';
import { useNeedsYou } from '@/hooks/useNeedsYou';
import { showLeadPage } from '@/hooks/useLeadNavigation';
import { boardCause } from '../column/boardText';
import { squadProgress } from '../column/overviewWork';
import { useOverview } from '../column/useOverview';
import { useTeamWork } from '../column/useTeamWork';
import { shouldFoldRows, useListFold } from './listFold';
import { WorkStatusCollapsibleSection, WorkStatusFoldRow } from './WorkStatusPrimitives';
import { SubagentStatusRow, type SquadStatus } from './SubagentStatusRow';
import { useReportWorkStatusPresence } from './presenceContext';
import { useOpenChildSession } from './useOpenChildSession';
import { useSubagentRows, type SubagentRow } from './useSubagentRows';

type Props = {
  sessionId: string | null;
  directory: string | null;
  visible?: boolean;
};

type StatusRow = SubagentRow | SquadStatus;
const rowKey = (row: StatusRow) => 'child' in row ? row.child.id : row.poolId;

const SECTION_ID = 'subagents';
const VIRTUALIZE_THRESHOLD = 20;
const FINISHED_SHOWN = 2;
const ESTIMATED_ROW_HEIGHT = 44;
const ESTIMATED_TOUCH_ROW_HEIGHT = 64;

const WorkStatusSubagentItem: React.FC<{
  row: SubagentRow;
  boardDetail?: string;
  directory: string | null;
  openChildSession: (sessionId: string, label: string, childDirectory: string | undefined) => void;
}> = React.memo(({ row, directory, openChildSession, boardDetail }) => {
  const { t } = useI18n();
  const label = row.child.title?.trim() || t('chat.workStatus.subagent.untitled');
  const handleClick = React.useCallback(() => {
    openChildSession(row.child.id, label, row.child.directory);
  }, [label, openChildSession, row.child.directory, row.child.id]);
  return (
    <SubagentStatusRow
      row={row}
      boardDetail={boardDetail}
      directory={directory}
      onClick={directory ? handleClick : undefined}
      ariaLabel={t('chat.workStatus.action.openSubagent', { name: label })}
    />
  );
});

export const WorkStatusSubagentsSection: React.FC<Props> = ({ sessionId, directory, visible = true }) => {
  const { key } = useLeadView(sessionId, directory ?? undefined);
  const rows = useSubagentRows(sessionId, directory);
  useSubagentExpansion(rows.length > 0 && (!key || isVSCodeRuntime()));
  return key && sessionId && directory && !isVSCodeRuntime()
    ? <LeadSubagents key={`${key}\n${directory}`} owner={key} sessionId={sessionId} directory={directory} visible={visible} agents={rows} />
    : <SubagentList sessionId={sessionId} directory={directory} rows={rows} />;
};

function LeadSubagents({ owner, sessionId, directory, visible, agents }: {
  owner: string; sessionId: string; directory: string; visible: boolean; agents: SubagentRow[];
}) {
  const i18n = useI18n();
  const needs = useNeedsYou(sessionId, directory, owner, visible);
  const sent = needs.current.sentAnswers.size + needs.current.sentSuggestions.size;
  const input = { sessionId, directory, sent, digestAt: needs.digest?.updatedAt, active: visible };
  const overview = useOverview(input);
  const { work } = useTeamWork({ ...input, pools: overview.data?.pools, needs });
  const { rows, details } = React.useMemo(() => {
    const details = new Map<string, string>();
    for (const section of [work.sections.stuck, work.sections.agents]) {
      for (const item of section.items) {
        if (item.kind !== 'session' || !item.sessionId || !item.cause) continue;
        const cause = boardCause(item, work.data?.at ?? 0, i18n.locale, i18n.t);
        if (cause) details.set(item.sessionId, cause);
      }
    }
    const squads = [...work.open, ...work.past].map((pool): SquadStatus => {
      const { poolId, state, startedAt, closedAt } = pool;
      const { note, warning, asking, working, finished } = squadProgress(pool, work, i18n);
      const busy = !finished && state !== 'paused' && working > 0;
      const attention = Boolean(asking || warning);
      const color = state === 'stopped' ? 'var(--status-error)' : attention ? 'var(--status-warning)'
        : finished ? 'var(--status-success)' : busy ? 'var(--status-info)' : 'var(--muted-foreground)';
      return { poolId, title: work.names.get(poolId) ?? poolId, detail: [note, warning].filter(Boolean).join(' · '),
        startedAt, closedAt, color, attention, finished, busy, tokens: work.data?.squadTokens?.[poolId] ?? pool.tokens ?? 0 };
    });
    const rank = (row: StatusRow) => {
      if (row.finished) return 3;
      if ('child' in row ? row.asked || row.blocked : row.attention) return 0;
      return row.busy ? 1 : 2;
    };
    const at = (row: StatusRow) => 'child' in row ? row.child.time.created : row.closedAt ?? row.startedAt ?? 0;
    const rows = [...agents, ...squads].sort((a, b) => rank(a) - rank(b) || at(b) - at(a));
    return { rows, details };
  }, [work, agents, i18n]);
  return <SubagentList sessionId={sessionId} directory={directory} rows={rows} details={details}
    openOverview={poolId => showLeadPage(sessionId, directory, poolId)} />;
}

function SubagentList({ sessionId, directory, rows, details, openOverview }: Props & {
  rows: StatusRow[]; details?: ReadonlyMap<string, string>; openOverview?: (poolId?: string) => void;
}) {
  const { t } = useI18n();
  const isMobile = useUIStore((state) => state.isMobile);
  const panelAvailable = !isMobile && !isVSCodeRuntime();
  const [scrollElement, setScrollElement] = React.useState<HTMLElement | null>(null);

  const openChildSession = useOpenChildSession(directory);

  useReportWorkStatusPresence('subagents', rows.length > 0);

  const [foldOpen, toggleFold] = useListFold(sessionId);
  const liveCount = rows.filter((row) => !row.finished).length;
  const limit = liveCount + FINISHED_SHOWN;
  const folds = shouldFoldRows(rows.length, limit);
  const shown = folds && !foldOpen ? rows.slice(0, limit) : rows;

  const virtualize = shown.length > VIRTUALIZE_THRESHOLD;
  const virtualizer = useVirtualizer({
    count: virtualize ? shown.length : 0,
    getScrollElement: () => scrollElement,
    estimateSize: () => (isMobile ? ESTIMATED_TOUCH_ROW_HEIGHT : ESTIMATED_ROW_HEIGHT),
    overscan: 4,
    enabled: virtualize && scrollElement !== null,
    initialRect: { width: 300, height: 336 },
  });

  if (rows.length === 0) return null;

  const busyChildren = rows.filter((row) => row.busy).length;
  const panelLabel = t(openOverview ? 'sessions.sidebar.run.menu.openOverview' : 'chat.workStatus.subagent.openPanel');
  const itemFor = (row: StatusRow) => 'child' in row
    ? <WorkStatusSubagentItem key={row.child.id} row={row} directory={directory} openChildSession={openChildSession} boardDetail={details?.get(row.child.id)} />
    : <SubagentStatusRow key={row.poolId} row={row} directory={directory} ariaLabel={`${row.title}. ${row.detail}`} onClick={() => openOverview?.(row.poolId)} />;

  return (
    <WorkStatusCollapsibleSection
      id={SECTION_ID}
      title={t('chat.workStatus.section.subagents')}
      icon="ai-agent"
      defaultExpanded
      summary={busyChildren > 0 ? `${busyChildren}/${rows.length}` : rows.length}
      titleAction={panelAvailable && directory ? (
        <Tooltip>
          <TooltipTrigger asChild>
            <span className="inline-flex shrink-0">
              <Button
                size="icon"
                variant="ghost"
                className="size-6 shrink-0 text-muted-foreground"
                onClick={() => openOverview ? openOverview() : openSubagentsPanel(directory)}
                aria-label={panelLabel}
              >
                <Icon name="external-link" className="size-[0.8125rem]" />
              </Button>
            </span>
          </TooltipTrigger>
          <TooltipContent side="top" sideOffset={6}>{panelLabel}</TooltipContent>
        </Tooltip>
      ) : undefined}
    >
      <ScrollableOverlay
        ref={setScrollElement}
        outerClassName="max-h-[21rem]"
        className={virtualize ? '[overflow-anchor:none]' : undefined}
        disableHorizontal
      >
        {virtualize ? (
          <div style={{ height: virtualizer.getTotalSize(), position: 'relative', width: '100%' }}>
            {virtualizer.getVirtualItems().map((item) => {
              const row = shown[item.index];
              if (!row) return null;
              return (
                <div
                  key={rowKey(row)}
                  data-index={item.index}
                  ref={isMobile ? virtualizer.measureElement : undefined}
                  style={{
                    position: 'absolute',
                    top: 0,
                    left: 0,
                    width: '100%',
                    transform: `translateY(${item.start}px)`,
                  }}
                >
                  {itemFor(row)}
                </div>
              );
            })}
          </div>
        ) : (
          shown.map(itemFor)
        )}
      </ScrollableOverlay>
      {folds ? (
        <WorkStatusFoldRow
          open={foldOpen}
          onToggle={toggleFold}
          label={t('chat.workStatus.list.earlier', { count: rows.length - limit })}
        />
      ) : null}
    </WorkStatusCollapsibleSection>
  );
}
