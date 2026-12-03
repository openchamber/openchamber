import React from 'react';

import { Icon } from '@/components/icon/Icon';
import type { IconName } from '@/components/icon/icons';
import { ContextPanelHeaderToolbar } from '@/components/layout/contextPanelHeaderSlot';
import { useToolbarFit } from '@/components/views/useDiffToolbarFit';
import { BusyDots } from '@/components/ui/busy-dots';
import { Button } from '@/components/ui/button';
import { useConfirmDialog } from '@/components/ui/confirm-dialog';
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuTrigger } from '@/components/ui/dropdown-menu';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { toast } from '@/components/ui';
import { dropdownTriggerVariants } from '@/components/ui/dropdown-trigger';
import { useI18n } from '@/lib/i18n';
import { getCurrentIntlLocale } from '@/lib/i18n/intl';
import type { I18nKey } from '@/lib/i18n/messages/en';
import { cn } from '@/lib/utils';
import { deleteWorkflowRun, fetchWorkflowRunDetail, startSavedWorkflow, type SavedWorkflow } from '@/lib/workflows/api';
import { canResumeWorkflowRun, isWorkflowRunOpen, type WorkflowRun, type WorkflowRunDetail } from '@/lib/workflows/model';
import { useWorkflowPanelStore } from '@/lib/workflows/panel';
import { useWorkflowProjectScope } from '@/lib/workflows/project';
import { useSavedWorkflows } from '@/lib/workflows/saved';
import { runGroupOf, useProjectWorkflowRuns, useWorkflowRunsStore } from '@/lib/workflows/store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { SavedWorkflowsList } from './SavedWorkflowsView';
import { WorkflowAgentsView } from './WorkflowAgentsView';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { WorkflowAnswerBlock } from './WorkflowAnswerBlock';
import { useWorkflowRunAction, workflowRunLook } from './workflowRunPresentation';
import { ScrollableOverlay } from '@/components/ui/ScrollableOverlay';

type View = 'agents' | 'log' | 'result' | 'script';

const WORKFLOWS_HEADER_FIT = {
  steps: ['data-workflows-header-compact', 'data-workflows-header-tight', 'data-workflows-header-narrow'],
} as const;

const VIEWS: readonly { id: View; icon: IconName; labelKey: I18nKey; tooltipKey: I18nKey }[] = [
  { id: 'agents', icon: 'flow-chart', labelKey: 'workflows.panel.view.agents', tooltipKey: 'contextTooltips.workspace.workflow.view.agents' },
  { id: 'log', icon: 'file-list-2', labelKey: 'workflows.panel.view.log', tooltipKey: 'contextTooltips.workspace.workflow.view.log' },
  { id: 'result', icon: 'checkbox-circle', labelKey: 'workflows.panel.view.result', tooltipKey: 'contextTooltips.workspace.workflow.view.result' },
  { id: 'script', icon: 'code-sslash', labelKey: 'workflows.panel.view.script', tooltipKey: 'contextTooltips.workspace.workflow.view.script' },
];

const LOG_REFRESH_MS = 1_500;

type RunDetailState = { detail: WorkflowRunDetail | null; failed: boolean };

const useRunDetail = (run: WorkflowRun, view: View): RunDetailState => {
  const [detail, setDetail] = React.useState<WorkflowRunDetail | null>(null);
  const [failedRunId, setFailedRunId] = React.useState<string | null>(null);
  const lastRead = React.useRef<{ runId: string; at: number } | null>(null);
  const wanted = view !== 'agents';
  const logTick = view === 'log' && (run.state === 'running' || run.state === 'waiting') ? run.logs.at(-1)?.at ?? 0 : 0;
  React.useEffect(() => {
    if (!wanted) return;
    let current = true;
    const previous = lastRead.current?.runId === run.id ? lastRead.current.at : 0;
    const delay = Math.max(0, previous + LOG_REFRESH_MS - Date.now());
    const timer = setTimeout(() => {
      lastRead.current = { runId: run.id, at: Date.now() };
      fetchWorkflowRunDetail(run.id)
        .then((next) => {
          if (!current) return;
          setDetail(next);
          setFailedRunId(null);
        })
        .catch(() => { if (current) setFailedRunId(run.id); });
    }, delay);
    return () => {
      current = false;
      clearTimeout(timer);
    };
  }, [logTick, run.id, run.state, wanted]);
  const own = detail?.runId === run.id ? detail : null;
  return { detail: own, failed: failedRunId === run.id };
};

const formatLogTime = (at: number): string => new Intl.DateTimeFormat(getCurrentIntlLocale(), {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
}).format(at);

const LogView: React.FC<{ run: WorkflowRun; detail: WorkflowRunDetail | null }> = ({ run, detail }) => {
  const { t } = useI18n();
  const logs = detail?.logs ?? run.logs;
  if (logs.length === 0) {
    return <p className="px-4 py-6 typography-meta text-muted-foreground">{t('workflows.panel.log.empty')}</p>;
  }
  return (
    <ol className="flex flex-col gap-1 px-3 py-3">
      {logs.map((line, index) => (
        <li key={`${line.at}-${index}`} className="flex min-w-0 gap-3 typography-meta">
          <span className="shrink-0 tabular-nums text-muted-foreground" dir="ltr">{formatLogTime(line.at)}</span>
          <span className="min-w-0 whitespace-pre-wrap break-words text-foreground" dir="auto">{line.message}</span>
        </li>
      ))}
    </ol>
  );
};

const ResultView: React.FC<{ run: WorkflowRun; detail: WorkflowRunDetail | null; failed: boolean }> = ({ run, detail, failed }) => {
  const { t } = useI18n();
  if (run.error && (run.state === 'failed' || run.state === 'stopped')) {
    return (
      <p dir="auto" className="px-4 py-6 typography-meta" style={{ color: run.state === 'failed' ? 'var(--status-error)' : undefined }}>
        {run.error}
      </p>
    );
  }
  if (run.state === 'awaiting-approval' || run.state === 'running' || run.state === 'waiting' || run.state === 'declined') {
    return <p className="px-4 py-6 typography-meta text-muted-foreground">{t('workflows.panel.result.pending')}</p>;
  }
  if (failed && !detail) return <p className="px-4 py-6 typography-meta text-muted-foreground">{t('workflows.panel.detail.loadFailed')}</p>;
  if (!detail) return <p className="px-4 py-6 typography-meta text-muted-foreground">{t('workflows.panel.agent.loading')}<BusyDots /></p>;
  const { result } = detail;
  if (!result || (result.kind === 'json' && result.value === null)) {
    return <p className="px-4 py-6 typography-meta text-muted-foreground">{t('workflows.panel.result.none')}</p>;
  }
  return (
    <div className="px-4 py-3">
      <WorkflowAnswerBlock answer={result} />
    </div>
  );
};

const ScriptView: React.FC<{ detail: WorkflowRunDetail | null; failed: boolean }> = ({ detail, failed }) => {
  const { t } = useI18n();
  if (!detail) {
    return (
      <p className="px-4 py-6 typography-meta text-muted-foreground">
        {failed ? t('workflows.panel.detail.loadFailed') : <>{t('workflows.panel.agent.loading')}<BusyDots /></>}
      </p>
    );
  }
  const args = detail.args;
  const hasArgs = args !== undefined && args !== null && JSON.stringify(args) !== '{}';
  return (
    <div className="flex flex-col gap-3 px-3 py-3">
      {hasArgs ? (
        <section>
          <h4 className="typography-micro font-medium text-muted-foreground">{t('workflows.panel.script.args')}</h4>
          <ScrollableOverlay as="pre" dir="ltr" outerClassName="overlay-scrollbar-wrapper--no-gutter oc-tile mt-1 rounded-lg" fillContainer={false} className="px-3 py-2 font-mono typography-micro text-foreground">{JSON.stringify(args, null, 2)}</ScrollableOverlay>
        </section>
      ) : null}
      <ScrollableOverlay as="pre" dir="ltr" outerClassName="overlay-scrollbar-wrapper--no-gutter oc-tile rounded-lg" fillContainer={false} className="px-3 py-2 font-mono typography-micro leading-relaxed text-foreground">{detail.script}</ScrollableOverlay>
    </div>
  );
};

const RunAction: React.FC<{ run: WorkflowRun }> = ({ run }) => {
  const { t } = useI18n();
  const { pending, act } = useWorkflowRunAction();
  const busy = pending === run.id;
  if (run.state === 'awaiting-approval') {
    return (
      <>
        <ButtonTooltip label={t('contextTooltips.workspace.workflow.approve')} side="bottom" className="shrink-0">
          <Button type="button" size="sm" disabled={busy} onClick={() => act(run.id, 'approve')} aria-label={t('chat.workflow.action.run')}>
            <Icon name="play" className="size-3.5" />
            <span className="workflows-header__action-label">{t('chat.workflow.action.run')}</span>
          </Button>
        </ButtonTooltip>
        <ButtonTooltip label={t('contextTooltips.workspace.workflow.decline')} side="bottom" className="shrink-0">
          <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act(run.id, 'decline')} aria-label={t('chat.workflow.action.decline')}>
            <Icon name="close" className="size-3.5" />
            <span className="workflows-header__action-label">{t('chat.workflow.action.decline')}</span>
          </Button>
        </ButtonTooltip>
      </>
    );
  }
  if (run.state === 'running' || run.state === 'waiting') {
    return (
      <ButtonTooltip label={t('contextTooltips.workspace.workflow.stop')} side="bottom" className="shrink-0">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act(run.id, 'stop')} aria-label={t('chat.workflow.action.stop')}>
          <Icon name="stop" className="size-3.5" />
          <span className="workflows-header__action-label">{t('chat.workflow.action.stop')}</span>
        </Button>
      </ButtonTooltip>
    );
  }
  if (canResumeWorkflowRun(run)) {
    return (
      <ButtonTooltip label={t('contextTooltips.workspace.workflow.resume')} side="bottom" className="shrink-0">
        <Button type="button" size="sm" variant="outline" disabled={busy} onClick={() => act(run.id, 'resume')} aria-label={t('chat.workflow.action.resume')}>
          <Icon name="restart" className="size-3.5" />
          <span className="workflows-header__action-label">{t('chat.workflow.action.resume')}</span>
        </Button>
      </ButtonTooltip>
    );
  }
  return null;
};

type SessionTitles = { get: (sessionId: string) => string | undefined };

const useSessionTitles = (): SessionTitles => {
  const sessions = useGlobalSessionsStore((state) => state.entityById);
  return React.useMemo(() => ({ get: (sessionId) => sessions.get(sessionId)?.title }), [sessions]);
};

const RunItem: React.FC<{ run: WorkflowRun; selected: boolean; caption?: string; onSelect: () => void }> = ({ run, selected, caption, onSelect }) => {
  const { t } = useI18n();
  const look = workflowRunLook(run.state);
  return (
    <DropdownMenuItem onSelect={onSelect}>
      <Icon name={look.icon} className="size-3.5 shrink-0" style={look.color ? { color: look.color } : undefined} aria-label={t(look.labelKey)} />
      <span className="flex min-w-0 flex-1 flex-col">
        <span className="truncate" dir="auto">{run.name}</span>
        {caption ? <span className="truncate typography-micro text-muted-foreground" dir="auto">{caption}</span> : null}
      </span>
      {selected ? <Icon name="check" className="size-3.5 shrink-0" /> : null}
    </DropdownMenuItem>
  );
};

const RunPicker: React.FC<{
  runs: WorkflowRun[];
  selected: WorkflowRun;
  sessionId: string | null;
  sessionTitles: SessionTitles;
  saved: SavedWorkflow[];
  onSelect: (runId: string) => void;
  onRunSaved: (name: string) => void;
  onShowSaved: () => void;
  onDelete: (() => void) | null;
}> = ({ runs, selected, sessionId, sessionTitles, saved, onSelect, onRunSaved, onShowSaved, onDelete }) => {
  const { t } = useI18n();
  const look = workflowRunLook(selected.state);
  const newestFirst = runs.slice().reverse();
  const own = newestFirst.filter((run) => run.parentSessionId && run.parentSessionId === sessionId);
  const triggered = newestFirst.filter((run) => !run.parentSessionId);
  const others = newestFirst.filter((run) => run.parentSessionId && run.parentSessionId !== sessionId);
  return (
    <DropdownMenu>
      <Tooltip>
        <TooltipTrigger asChild>
          <DropdownMenuTrigger asChild>
            <button type="button" aria-label={t('workflows.panel.runPicker')} className={cn(dropdownTriggerVariants(), 'max-w-[14rem] shrink-0')}>
              <Icon name={look.icon} className="size-3.5" style={look.color ? { color: look.color } : undefined} />
              <span className="workflows-header__run-name min-w-0 truncate" dir="auto">{selected.name}</span>
              <Icon name="arrow-down-s" className="size-4" />
            </button>
          </DropdownMenuTrigger>
        </TooltipTrigger>
        <TooltipContent side="bottom" sideOffset={6}>{t('contextTooltips.workspace.workflow.pickRun')}</TooltipContent>
      </Tooltip>
      <DropdownMenuContent align="start" className="max-h-[min(var(--available-height),28rem)] w-[18rem] max-w-[calc(100vw-2rem)] overflow-y-auto">
        {own.length > 0 ? (
          <>
            <DropdownMenuLabel>{t('workflows.panel.picker.thisSession')}</DropdownMenuLabel>
            {own.map((run) => <RunItem key={run.id} run={run} selected={run.id === selected.id} onSelect={() => onSelect(run.id)} />)}
          </>
        ) : null}
        {triggered.length > 0 ? (
          <>
            {own.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>{t('workflows.panel.picker.triggered')}</DropdownMenuLabel>
            {triggered.map((run) => <RunItem key={run.id} run={run} selected={run.id === selected.id} onSelect={() => onSelect(run.id)} />)}
          </>
        ) : null}
        {others.length > 0 ? (
          <>
            {own.length > 0 || triggered.length > 0 ? <DropdownMenuSeparator /> : null}
            <DropdownMenuLabel>{t('workflows.panel.picker.otherSessions')}</DropdownMenuLabel>
            {others.map((run) => (
              <RunItem
                key={run.id}
                run={run}
                selected={run.id === selected.id}
                caption={(run.parentSessionId && sessionTitles.get(run.parentSessionId)) || t('workflows.panel.picker.untitledSession')}
                onSelect={() => onSelect(run.id)}
              />
            ))}
          </>
        ) : null}
        {saved.length > 0 ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuLabel>{t('workflows.panel.picker.saved')}</DropdownMenuLabel>
            {saved.map((workflow) => (
              <DropdownMenuItem key={workflow.name} disabled={Boolean(workflow.error)} onSelect={() => onRunSaved(workflow.name)} title={workflow.error ?? workflow.description}>
                <Icon name="play" className="size-3.5 shrink-0" />
                <span className="min-w-0 flex-1 truncate" dir="auto">{workflow.name}</span>
              </DropdownMenuItem>
            ))}
            <DropdownMenuItem onSelect={onShowSaved}>
              <Icon name="list-settings" className="size-3.5 shrink-0" />
              <span className="min-w-0 flex-1 truncate">{t('workflows.panel.saved.manage')}</span>
            </DropdownMenuItem>
          </>
        ) : null}
        {onDelete ? (
          <>
            <DropdownMenuSeparator />
            <DropdownMenuItem variant="destructive" onSelect={onDelete}>
              <Icon name="delete-bin" className="size-3.5 shrink-0" />
              {t('workflows.panel.delete.action')}
            </DropdownMenuItem>
          </>
        ) : null}
      </DropdownMenuContent>
    </DropdownMenu>
  );
};

const useRunSavedWorkflow = (directory: string | null, scriptDirectory: string | null, sessionId: string | null, selectionKey: string) => {
  const { t } = useI18n();
  const { confirm, dialog } = useConfirmDialog();
  const select = useWorkflowPanelStore((state) => state.select);
  const run = React.useCallback(async (name: string) => {
    if (!directory || !scriptDirectory) return;
    const confirmed = await confirm({
      title: t('workflows.panel.saved.confirmTitle', { name }),
      message: sessionId ? t('workflows.panel.saved.confirmHere') : t('workflows.panel.saved.confirmNew'),
      action: t('workflows.panel.saved.confirmAction'),
    });
    if (!confirmed) return;
    try {
      const started = await startSavedWorkflow({ directory, scriptDirectory, sessionId, name });
      if (sessionId) {
        select(selectionKey, started.runId);
      } else {
        select(started.sessionId, started.runId);
        useSessionUIStore.getState().setCurrentSession(started.sessionId, directory);
      }
    } catch (error) {
      toast.error(t('workflows.panel.saved.failed'), { description: error instanceof Error ? error.message : undefined });
    }
  }, [confirm, directory, scriptDirectory, select, selectionKey, sessionId, t]);
  return { run, dialog };
};

const SavedView: React.FC<{
  directory: string | null;
  saved: SavedWorkflow[];
  runs: WorkflowRun[];
  onRunSaved: (name: string) => void;
  onBack: (() => void) | null;
}> = ({ directory, saved, runs, onRunSaved, onBack }) => {
  const { t } = useI18n();
  return (
    <div className="flex h-full min-h-0 flex-col">
      <ContextPanelHeaderToolbar>
        <div className="flex min-w-0 flex-1 items-center gap-1.5 ps-1 pe-1">
          {onBack ? (
            <ButtonTooltip label={t('workflows.panel.saved.back')} side="bottom" className="shrink-0">
              <Button type="button" size="sm" variant="ghost" onClick={onBack} aria-label={t('workflows.panel.saved.back')}>
                <Icon name="arrow-left" className="size-3.5" />
              </Button>
            </ButtonTooltip>
          ) : null}
          <span className="min-w-0 truncate typography-meta text-foreground">{t('workflows.panel.picker.saved')}</span>
        </div>
      </ContextPanelHeaderToolbar>
      <ScrollableOverlay outerClassName="min-h-0 flex-1" disableHorizontal>
        <div className="flex flex-col gap-2 px-3 py-3">
          {runs.length === 0 ? <p className="typography-meta text-muted-foreground">{t('workflows.panel.emptyProject')}</p> : null}
          <SavedWorkflowsList directory={directory} saved={saved} runs={runs} onRunSaved={onRunSaved} />
        </div>
      </ScrollableOverlay>
    </div>
  );
};

export const WorkflowsPanel: React.FC<{ directory: string | null }> = ({ directory }) => {
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const scope = useWorkflowProjectScope(directory);
  const runs = useProjectWorkflowRuns(scope);
  const saved = useSavedWorkflows(scope?.savedDirectory ?? null);
  const selectionKey = sessionId ?? `directory:${directory ?? ''}`;
  const selectedId = useWorkflowPanelStore((state) => state.selectedBySession[selectionKey]);
  const { run: runSaved, dialog } = useRunSavedWorkflow(directory, scope?.savedDirectory ?? null, sessionId, selectionKey);
  const [savedOpenedOn, setSavedOpenedOn] = React.useState<string | null | undefined>(undefined);
  const revealed = useWorkflowPanelStore((state) => state.revealed);
  const [shownReveal, setShownReveal] = React.useState(revealed);
  if (shownReveal !== revealed) {
    setShownReveal(revealed);
    setSavedOpenedOn(undefined);
  }
  const showSaved = savedOpenedOn !== undefined && savedOpenedOn === (selectedId ?? null);
  const run = runs.find((candidate) => candidate.id === selectedId)
    ?? runs.filter((candidate) => candidate.parentSessionId && candidate.parentSessionId === sessionId).at(-1)
    ?? runs.at(-1)
    ?? null;

  return (
    <>
      {dialog}
      {run && !showSaved
        ? <WorkflowRunView sessionId={sessionId} selectionKey={selectionKey} runs={runs} saved={saved} run={run} directory={directory} onRunSaved={(name) => void runSaved(name)} onShowSaved={() => setSavedOpenedOn(selectedId ?? null)} />
        : <SavedView directory={scope?.savedDirectory ?? null} saved={saved} runs={runs} onRunSaved={(name) => void runSaved(name)} onBack={run ? () => setSavedOpenedOn(undefined) : null} />}
    </>
  );
};

const WorkflowRunView: React.FC<{
  sessionId: string | null;
  selectionKey: string;
  runs: WorkflowRun[];
  saved: SavedWorkflow[];
  run: WorkflowRun;
  directory: string | null;
  onRunSaved: (name: string) => void;
  onShowSaved: () => void;
}> = ({ sessionId, selectionKey, runs, saved, run, directory, onRunSaved, onShowSaved }) => {
  const { t } = useI18n();
  const select = useWorkflowPanelStore((state) => state.select);
  const sessionTitles = useSessionTitles();
  const [view, setView] = React.useState<View>('agents');
  const revealed = useWorkflowPanelStore((state) => state.revealed);
  const [shownReveal, setShownReveal] = React.useState(revealed);
  if (shownReveal !== revealed) {
    setShownReveal(revealed);
    setView('agents');
  }
  const { detail, failed } = useRunDetail(run, view);
  const headerRef = React.useRef<HTMLDivElement | null>(null);
  useToolbarFit(headerRef, WORKFLOWS_HEADER_FIT);
  const { confirm, dialog } = useConfirmDialog();
  const open = isWorkflowRunOpen(run);
  const owner = run.parentSessionId;
  const foreign = owner !== null && owner !== sessionId;

  const deleteRun = async () => {
    const confirmed = await confirm({
      title: t('workflows.panel.delete.title', { name: run.name }),
      message: t('workflows.panel.delete.message'),
      action: t('workflows.panel.delete.confirm'),
      destructive: true,
    });
    if (!confirmed) return;
    try {
      await deleteWorkflowRun(run.id);
      useWorkflowRunsStore.getState().remove(runGroupOf(run), run.id);
    } catch (error) {
      toast.error(t('workflows.panel.delete.failed'), { description: error instanceof Error ? error.message : undefined });
    }
  };

  const openOwnerSession = () => {
    if (!owner) return;
    select(owner, run.id);
    useSessionUIStore.getState().setCurrentSession(owner, run.directory);
  };

  return (
    <div className="flex h-full min-h-0 flex-col">
      {dialog}
      <ContextPanelHeaderToolbar>
        <div ref={headerRef} className="workflows-header flex min-w-0 flex-1 flex-nowrap items-center gap-1.5 overflow-hidden ps-1 pe-1">
          <RunPicker
            runs={runs}
            selected={run}
            sessionId={sessionId}
            sessionTitles={sessionTitles}
            saved={saved}
            onSelect={(runId) => select(selectionKey, runId)}
            onRunSaved={onRunSaved}
            onShowSaved={onShowSaved}
            onDelete={open ? null : () => void deleteRun()}
          />
          <nav className="flex shrink-0 items-center gap-1" aria-label={t('workflows.panel.view.label')}>
            {VIEWS.map((entry) => {
              const active = entry.id === view;
              return (
                <Tooltip key={entry.id}>
                  <TooltipTrigger asChild>
                    <button
                      type="button"
                      onClick={() => setView(entry.id)}
                      aria-current={active ? 'page' : undefined}
                      aria-label={t(entry.labelKey)}
                      className={cn(
                        'flex h-7 shrink-0 items-center gap-1.5 rounded-md px-2 transition-colors',
                        active ? 'bg-interactive-selection text-interactive-selection-foreground' : 'text-muted-foreground hover:text-foreground',
                      )}
                    >
                      <Icon name={entry.icon} className="size-3.5 shrink-0" />
                      <span className="workflows-header__label whitespace-nowrap typography-meta">{t(entry.labelKey)}</span>
                    </button>
                  </TooltipTrigger>
                  <TooltipContent side="bottom" sideOffset={6}>{t(entry.tooltipKey)}</TooltipContent>
                </Tooltip>
              );
            })}
          </nav>
          <div aria-hidden className="min-w-0 flex-1" />
          {foreign ? (
            <Tooltip>
              <TooltipTrigger asChild>
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  onClick={openOwnerSession}
                  aria-label={t('workflows.panel.agent.openSession')}
                >
                  <Icon name="chat-4" className="size-3.5" />
                  <span className="workflows-header__action-label">{t('workflows.panel.agent.openSession')}</span>
                </Button>
              </TooltipTrigger>
              <TooltipContent side="bottom" sideOffset={6}>{(owner && sessionTitles.get(owner)) || t('workflows.panel.picker.untitledSession')}</TooltipContent>
            </Tooltip>
          ) : null}
          <RunAction run={run} />
        </div>
      </ContextPanelHeaderToolbar>
      {view === 'agents' ? (
        <div className="min-h-0 flex-1"><WorkflowAgentsView key={run.id} run={run} directory={directory} /></div>
      ) : (
        <ScrollableOverlay outerClassName="min-h-0 flex-1" disableHorizontal>
          {view === 'log' ? <LogView run={run} detail={detail} /> : null}
          {view === 'result' ? <ResultView run={run} detail={detail} failed={failed} /> : null}
          {view === 'script' ? <ScriptView detail={detail} failed={failed} /> : null}
        </ScrollableOverlay>
      )}
    </div>
  );
};
