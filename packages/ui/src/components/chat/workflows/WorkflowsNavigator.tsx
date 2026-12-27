import React from 'react';

import { formatTelemetryDuration } from '@/components/chat/work-status/telemetry';
import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';
import { useI18n } from '@/lib/i18n';
import { cn } from '@/lib/utils';
import type { SavedWorkflow } from '@/lib/workflows/api';
import { openWorkflowQuestions, type WorkflowRun } from '@/lib/workflows/model';
import { buildWorkflowNavigation, HISTORY_GROUP_PREVIEW, type WorkflowRunGroup } from '@/lib/workflows/navigation';
import { savedWorkflowIcon, useOwnerLabel, useRunOrigin, useRunTimeLabel, type SessionTitles } from './workflowRunLabels';
import { workflowRunLook } from './workflowRunPresentation';

type WorkflowSelection = { kind: 'run'; runId: string } | { kind: 'saved'; name: string } | null;

type NavigatorProps = {
  runs: WorkflowRun[];
  saved: SavedWorkflow[];
  titles: SessionTitles;
  selection: WorkflowSelection;
  actionsAtRest: boolean;
  ownsHeader: boolean;
  touch: boolean;
  onSelectRun: (runId: string) => void;
  onSelectSaved: (name: string) => void;
  onRunSaved: (workflow: SavedWorkflow) => void;
  onNew: () => void;
};

const TouchContext = React.createContext(false);

const rowClass = (selected: boolean, touch: boolean) => cn(
  'group/row flex w-full min-w-0 items-center gap-2 rounded-md px-2 py-1 text-start transition-colors',
  touch ? 'min-h-11' : 'min-h-8',
  selected ? 'bg-interactive-selection text-interactive-selection-foreground' : 'text-foreground/80 hover:bg-interactive-hover/50 hover:text-foreground',
);

const Caption: React.FC<{ label: string; count?: number }> = ({ label, count }) => (
  <div className="flex items-center gap-1.5 px-2 pb-1 pt-4 typography-meta text-muted-foreground">
    <span className="min-w-0 truncate">{label}</span>
    {count !== undefined ? <span className="ms-auto tabular-nums typography-micro" dir="auto">{count}</span> : null}
  </div>
);

const RunRow: React.FC<{ run: WorkflowRun; title: string; detail: string; selected: boolean; onSelect: () => void }> = ({ run, title, detail, selected, onSelect }) => {
  const { t } = useI18n();
  const look = workflowRunLook(openWorkflowQuestions(run).length > 0 ? 'waiting' : run.state);
  const touch = React.useContext(TouchContext);
  return (
    <button type="button" onClick={onSelect} aria-current={selected ? 'true' : undefined} className={cn(rowClass(selected, touch), 'flex-col items-stretch gap-0')} title={`${title}\n${detail}`}>
      <span className="flex min-w-0 items-center gap-1.5">
        <Icon name={look.icon} className="size-3 shrink-0" style={look.color ? { color: look.color } : undefined} aria-label={t(look.labelKey)} />
        <span className="min-w-0 flex-1 truncate oc-ui-start-align typography-meta" dir="auto">{title}</span>
      </span>
      {detail ? <span className="truncate oc-ui-start-align typography-micro text-muted-foreground" dir="auto">{detail}</span> : null}
    </button>
  );
};

const useRunDetail = (titles: SessionTitles) => {
  const { t } = useI18n();
  const origin = useRunOrigin(titles);
  return React.useCallback((run: WorkflowRun, withQuestion: boolean) => {
    const question = withQuestion ? openWorkflowQuestions(run)[0] : undefined;
    if (question) return question.question;
    if (run.state === 'awaiting-approval') return t('workflows.panel.nav.awaitingApproval');
    const parts = [origin(run)];
    if (run.startedAt !== undefined && run.endedAt !== undefined) parts.push(formatTelemetryDuration(run.endedAt - run.startedAt));
    if (run.state === 'failed' && run.error) parts.push(run.error);
    return parts.join(' · ');
  }, [origin, t]);
};

const HistoryGroup: React.FC<{
  group: WorkflowRunGroup;
  open: boolean;
  searching: boolean;
  selectedRunId: string | null;
  savedNames: ReadonlySet<string>;
  detail: (run: WorkflowRun, withQuestion: boolean) => string;
  onToggle: () => void;
  onSelectRun: (runId: string) => void;
}> = ({ group, open, searching, selectedRunId, savedNames, detail, onToggle, onSelectRun }) => {
  const { t } = useI18n();
  const timeLabel = useRunTimeLabel();
  const [showAll, setShowAll] = React.useState(false);
  const shown = searching || showAll ? group.runs : group.runs.slice(0, HISTORY_GROUP_PREVIEW);
  const hidden = group.runs.length - shown.length;
  const touch = React.useContext(TouchContext);
  return (
    <div>
      <button type="button" onClick={onToggle} aria-expanded={open} className={cn(touch ? 'h-11' : 'h-7', 'flex w-full min-w-0 items-center gap-1.5 rounded-md px-2 text-start text-[var(--oc-text-intermediate)] transition-colors hover:text-foreground focus-visible:text-foreground')}>
        <Icon name="arrow-right-s" className={cn('size-3.5 shrink-0 text-muted-foreground transition-transform', open && 'rotate-90 rtl:-rotate-90')} />
        <span className="min-w-0 truncate typography-meta" dir="auto">{group.name}</span>
        {savedNames.has(group.name) ? null : <span className="shrink-0 typography-micro text-muted-foreground">{t('workflows.panel.nav.notSaved')}</span>}
        <span className="ms-auto shrink-0 tabular-nums typography-micro text-muted-foreground" dir="auto">{group.runs.length}</span>
      </button>
      {open ? (
        <div className="flex flex-col ps-3.5">
          {shown.map((run) => (
            <RunRow key={run.id} run={run} title={timeLabel(run.createdAt)} detail={detail(run, false)} selected={run.id === selectedRunId} onSelect={() => onSelectRun(run.id)} />
          ))}
          {hidden > 0 ? (
            <button type="button" onClick={() => setShowAll(true)} className={cn('self-start px-2 typography-micro', touch ? 'min-h-11' : 'py-1', ' text-muted-foreground hover:text-foreground')}>
              {t('workflows.panel.nav.showMore', { count: hidden })}
            </button>
          ) : null}
        </div>
      ) : null}
    </div>
  );
};

const SavedRow: React.FC<{ workflow: SavedWorkflow; selected: boolean; actionsAtRest: boolean; onSelect: () => void; onRun: () => void }> = ({ workflow, selected, actionsAtRest, onSelect, onRun }) => {
  const { t } = useI18n();
  const touch = React.useContext(TouchContext);
  return (
    <div className={cn(rowClass(selected, touch), 'p-0 pe-1')}>
      <button type="button" onClick={onSelect} aria-current={selected ? 'true' : undefined} className="flex min-w-0 flex-1 flex-col px-2 py-1 text-start" title={workflow.error ?? workflow.description}>
        <span className="flex min-w-0 items-center gap-1.5">
          <Icon name={workflow.error ? 'error-warning' : savedWorkflowIcon(workflow)} className="size-3 shrink-0 text-muted-foreground" style={workflow.error ? { color: 'var(--status-warning)' } : undefined} />
          <span className="min-w-0 flex-1 truncate oc-ui-start-align typography-meta" dir="auto">{workflow.name}</span>
        </span>
        {workflow.error || workflow.description ? <span className="truncate oc-ui-start-align typography-micro text-muted-foreground" dir="auto">{workflow.error ?? workflow.description}</span> : null}
      </button>
      {workflow.error ? null : (
        <ButtonTooltip label={t('workflows.panel.saved.runAria', { name: workflow.name })} className="shrink-0">
          <Button
            type="button"
            size="xs"
            variant="ghost"
            onClick={onRun}
            aria-label={t('workflows.panel.saved.runAria', { name: workflow.name })}
            className={cn(!actionsAtRest && 'opacity-0 group-hover/row:opacity-100 focus-visible:opacity-100')}
          >
            <Icon name="play" className="size-3.5" />
          </Button>
        </ButtonTooltip>
      )}
    </div>
  );
};

export const WorkflowsNavigator: React.FC<NavigatorProps> = ({ runs, saved, titles, selection, actionsAtRest, ownsHeader, touch, onSelectRun, onSelectSaved, onRunSaved, onNew }) => {
  const { t } = useI18n();
  const [query, setQuery] = React.useState('');
  const ownerLabel = useOwnerLabel();
  const navigation = React.useMemo(() => buildWorkflowNavigation(runs, saved, query, (sessionId) => ownerLabel(titles(sessionId))), [ownerLabel, query, runs, saved, titles]);
  const detail = useRunDetail(titles);
  const selectedRunId = selection?.kind === 'run' ? selection.runId : null;
  const selectedGroup = selectedRunId ? navigation.history.find((group) => group.runs.some((run) => run.id === selectedRunId))?.name ?? null : null;
  const [openByUser, setOpenByUser] = React.useState<ReadonlyMap<string, boolean>>(() => new Map());
  const savedNames = React.useMemo(() => new Set(saved.map((workflow) => workflow.name)), [saved]);
  const searching = query.trim().length > 0;
  const isOpen = (name: string, index: number) => searching || (openByUser.get(name) ?? (index === 0 || name === selectedGroup));
  const toggle = (name: string, open: boolean) => setOpenByUser((current) => new Map(current).set(name, !open));
  const empty = navigation.needsYou.length === 0 && navigation.running.length === 0 && navigation.saved.length === 0 && navigation.history.length === 0;

  const searchRow = (
    <div className={cn('flex min-w-0 items-center gap-1.5', ownsHeader ? 'flex-1 px-1' : 'shrink-0 px-2 pt-2')}>
        <div className="relative min-w-0 flex-1">
          <Icon name="search" className="pointer-events-none absolute inset-s-2 top-1/2 size-3.5 -translate-y-1/2 text-muted-foreground" />
          <Input
            inputSize="compact"
            value={query}
            onChange={(event) => setQuery(event.target.value)}
            placeholder={t('workflows.panel.nav.search')}
            aria-label={t('workflows.panel.nav.searchAria')}
            className="ps-7 typography-meta"
          />
        </div>
        <ButtonTooltip label={t('workflows.panel.nav.newTooltip')} className="shrink-0">
          <Button type="button" size="sm" onClick={onNew}>
            <Icon name="add" className="size-3.5" />
            {t('workflows.panel.nav.new')}
          </Button>
        </ButtonTooltip>
    </div>
  );

  return (
    <TouchContext.Provider value={touch}>
    <div className="flex h-full min-h-0 flex-col">
      {ownsHeader ? <ContextPanelHeaderToolbar>{searchRow}</ContextPanelHeaderToolbar> : searchRow}
      <ScrollableOverlay outerClassName="min-h-0 flex-1" className="px-1.5 pb-3" disableHorizontal>
        {empty && searching ? <p className="px-2 pt-4 typography-meta text-muted-foreground" dir="auto">{t('workflows.panel.nav.noMatches', { query: query.trim() })}</p> : null}
        {navigation.needsYou.length > 0 ? (
          <section>
            <Caption label={t('workflows.panel.nav.needsYou')} count={navigation.needsYou.length} />
            {navigation.needsYou.map((run) => <RunRow key={run.id} run={run} title={run.name} detail={detail(run, true)} selected={run.id === selectedRunId} onSelect={() => onSelectRun(run.id)} />)}
          </section>
        ) : null}
        {navigation.running.length > 0 ? (
          <section>
            <Caption label={t('workflows.panel.nav.running')} count={navigation.running.length} />
            {navigation.running.map((run) => <RunRow key={run.id} run={run} title={run.name} detail={detail(run, false)} selected={run.id === selectedRunId} onSelect={() => onSelectRun(run.id)} />)}
          </section>
        ) : null}
        {navigation.saved.length > 0 ? (
          <section>
            <Caption label={t('workflows.panel.nav.saved')} count={navigation.saved.length} />
            {navigation.saved.map((workflow) => (
              <SavedRow
                key={workflow.name}
                workflow={workflow}
                selected={selection?.kind === 'saved' && selection.name === workflow.name}
                actionsAtRest={actionsAtRest}
                onSelect={() => onSelectSaved(workflow.name)}
                onRun={() => onRunSaved(workflow)}
              />
            ))}
          </section>
        ) : null}
        {navigation.history.length > 0 ? (
          <section>
            <Caption label={t('workflows.panel.nav.history')} />
            {navigation.history.map((group, index) => (
              <HistoryGroup
                key={group.name}
                group={group}
                open={isOpen(group.name, index)}
                searching={searching}
                selectedRunId={selectedRunId}
                savedNames={savedNames}
                detail={detail}
                onToggle={() => toggle(group.name, isOpen(group.name, index))}
                onSelectRun={onSelectRun}
              />
            ))}
          </section>
        ) : null}
      </ScrollableOverlay>
    </div>
    </TouchContext.Provider>
  );
};
