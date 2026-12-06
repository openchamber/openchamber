import React from 'react';

import { Icon } from '@/components/icon/Icon';
import { ButtonTooltip } from '@/components/ui/action-toolbar';
import { Button } from '@/components/ui/button';
import { useWidthAtLeast } from '@/hooks/useWidthAtLeast';
import { ResizableSidebarColumn } from '@/components/ui/ResizableSidebarColumn';
import { useI18n } from '@/lib/i18n';
import { selectWorkflowsShown } from '@/lib/workflows/availability';
import { fetchWorkflowRunDetail, rerunWorkflowRun, startSavedWorkflow, type SavedWorkflow } from '@/lib/workflows/api';
import type { WorkflowRun, WorkflowRunDetail } from '@/lib/workflows/model';
import { workflowOfRun } from '@/lib/workflows/navigation';
import { useWorkflowPanelStore, workflowDraftKey, type WorkflowPanelScreen } from '@/lib/workflows/panel';
import { useWorkflowProjectScope } from '@/lib/workflows/project';
import { useReloadSavedAfterSession, useSavedWorkflows, useSavedWorkflowsStore } from '@/lib/workflows/saved';
import { useProjectWorkflowRuns } from '@/lib/workflows/store';
import { clampWorkflowsSidebarWidth, DEFAULT_WORKFLOWS_SIDEBAR_WIDTH, useUIStore } from '@/stores/useUIStore';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { NewWorkflowForm } from './NewWorkflowForm';
import { SavedWorkflowPage } from './SavedWorkflowPage';
import { WorkflowRunDialog, type WorkflowRunRequest } from './WorkflowRunDialog';
import { WorkflowRunView } from './WorkflowRunView';
import { WorkflowsNavigator } from './WorkflowsNavigator';
import { useSessionTitles } from './workflowRunLabels';
import { WorkflowsEmptyState, WorkflowsEnableState, type NewWorkflowPreset } from './WorkflowsStartScreens';

const WIDE_PANEL_PX = 680;
const NARROW_PANEL_PX = 640;

const RUN_SCREEN: WorkflowPanelScreen = { kind: 'run' };

export const WorkflowsPanel: React.FC<{ directory: string | null }> = ({ directory }) => {
  const shown = useUIStore(selectWorkflowsShown);
  return <div data-workflows-panel className="contents">{shown ? <WorkflowsPanelBody directory={directory} /> : <WorkflowsEnableState />}</div>;
};

const useRunStarters = (directory: string | null, savedDirectory: string | null, sessionId: string | null, selectionKey: string, onStarted: () => void) => {
  const { t } = useI18n();
  const select = useWorkflowPanelStore((state) => state.select);
  const [request, setRequest] = React.useState<WorkflowRunRequest | null>(null);

  const runSaved = React.useCallback((workflow: SavedWorkflow) => {
    if (!directory || !savedDirectory) return;
    setRequest({
      title: t('workflows.panel.saved.confirmTitle', { name: workflow.name }),
      notes: [sessionId ? t('workflows.panel.saved.confirmHere') : t('workflows.panel.saved.confirmNew')],
      spec: workflow.args ?? null,
      run: async (args) => {
        const started = await startSavedWorkflow({ directory, scriptDirectory: savedDirectory, sessionId, name: workflow.name, args });
        if (sessionId) {
          select(selectionKey, started.runId);
        } else {
          select(started.sessionId, started.runId);
          useSessionUIStore.getState().setCurrentSession(started.sessionId, directory);
        }
        onStarted();
      },
    });
  }, [directory, onStarted, savedDirectory, select, selectionKey, sessionId, t]);

  const runAgain = React.useCallback(async (run: WorkflowRun, known: WorkflowRunDetail | null) => {
    const [detail] = await Promise.all([
      fetchWorkflowRunDetail(run.id, savedDirectory).catch(() => known),
      savedDirectory ? useSavedWorkflowsStore.getState().load(savedDirectory) : undefined,
    ]);
    const file = detail?.saved ?? null;
    const version = !file
      ? t('workflows.panel.runDialog.versionScript')
      : file.status === 'same'
        ? t('workflows.panel.runDialog.versionSame', { path: file.path })
        : file.status === 'changed'
          ? t('workflows.panel.runDialog.versionChanged', { path: file.path })
          : t('workflows.panel.runDialog.versionMissing', { path: file.path });
    const current = savedDirectory ? useSavedWorkflowsStore.getState().byDirectory[savedDirectory] ?? [] : [];
    const workflow = file && file.status !== 'missing' ? current.find((entry) => entry.name === file.name) : undefined;
    setRequest({
      title: t('workflows.panel.runDialog.againTitle', { name: run.name }),
      notes: [version, t(run.parentSessionId ? 'workflows.panel.runDialog.againSession' : 'workflows.panel.runDialog.againOwnerless')],
      spec: workflow?.args ?? null,
      from: detail?.args,
      run: async (args) => {
        const started = await rerunWorkflowRun(run.id, { scriptDirectory: savedDirectory, args });
        select(selectionKey, started.runId);
        onStarted();
      },
    });
  }, [onStarted, savedDirectory, select, selectionKey, t]);

  const dialog = <WorkflowRunDialog request={request} onClose={() => setRequest(null)} />;
  return { runSaved, runAgain, dialog };
};

const WorkflowsPanelBody: React.FC<{ directory: string | null }> = ({ directory }) => {
  const { t } = useI18n();
  const sessionId = useSessionUIStore((state) => state.currentSessionId);
  const scope = useWorkflowProjectScope(directory);
  const savedDirectory = scope?.savedDirectory ?? null;
  const runs = useProjectWorkflowRuns(scope);
  const saved = useSavedWorkflows(savedDirectory);
  const selectionKey = sessionId ?? `directory:${directory ?? ''}`;
  const selectedId = useWorkflowPanelStore((state) => state.selectedBySession[selectionKey]);
  const select = useWorkflowPanelStore((state) => state.select);
  const titles = useSessionTitles(runs);
  const isMobile = useUIStore((state) => state.isMobile);
  const [measure, wideEnough] = useWidthAtLeast<HTMLDivElement>(WIDE_PANEL_PX, NARROW_PANEL_PX);
  const wide = !isMobile && wideEnough;
  const scopeKey = savedDirectory ?? directory ?? '';
  const screen = useWorkflowPanelStore((state) => state.screenByScope[scopeKey]) ?? RUN_SCREEN;
  const showScreen = useWorkflowPanelStore((state) => state.showScreen);
  const setScreen = React.useCallback((next: WorkflowPanelScreen) => showScreen(scopeKey, next), [scopeKey, showScreen]);
  const [sidebarOpen, setSidebarOpen] = React.useState(true);
  const sidebarWidth = useUIStore((state) => state.workflowsSidebarWidth);
  const setSidebarWidth = useUIStore((state) => state.setWorkflowsSidebarWidth);
  const showRun = React.useCallback(() => setScreen(RUN_SCREEN), [setScreen]);
  const writer = useWorkflowPanelStore((state) => state.writerByScope[scopeKey]) ?? null;
  useReloadSavedAfterSession(writer, savedDirectory);
  const { runSaved, runAgain, dialog } = useRunStarters(directory, savedDirectory, sessionId, selectionKey, showRun);

  const run = runs.find((candidate) => candidate.id === selectedId)
    ?? runs.filter((candidate) => candidate.parentSessionId && candidate.parentSessionId === sessionId).at(-1)
    ?? runs.at(-1)
    ?? null;
  const savedOnScreen = screen.kind === 'saved' ? saved.find((workflow) => workflow.name === screen.name) ?? null : null;
  const nothingYet = runs.length === 0 && saved.length === 0;
  const listShown = wide ? sidebarOpen || (screen.kind === 'list' && !run) : screen.kind === 'list' || (screen.kind === 'run' && !run && !nothingYet);

  const selectRun = (runId: string) => {
    select(selectionKey, runId);
    setScreen(RUN_SCREEN);
  };
  const openNew = (preset: NewWorkflowPreset | null, edit: string | null = null) => useWorkflowPanelStore.getState().openForm(scopeKey, edit, preset);

  const lead = wide ? (
    <ButtonTooltip label={t(sidebarOpen ? 'workflows.panel.nav.hideList' : 'workflows.panel.nav.showList')} side="bottom" className="shrink-0">
      <Button type="button" size="sm" variant="ghost" aria-pressed={sidebarOpen} onClick={() => setSidebarOpen(!sidebarOpen)} aria-label={t(sidebarOpen ? 'workflows.panel.nav.hideList' : 'workflows.panel.nav.showList')} className="oc-quiet-icon">
        <Icon name="layout-left" className="size-4" />
      </Button>
    </ButtonTooltip>
  ) : nothingYet && screen.kind !== 'new' ? null : (
    <ButtonTooltip label={t('workflows.panel.nav.back')} side="bottom" className="shrink-0">
      <Button type="button" size="sm" variant="ghost" onClick={() => setScreen(nothingYet ? RUN_SCREEN : { kind: 'list' })} aria-label={t('workflows.panel.nav.back')}>
        <Icon name="arrow-left" className="size-4" />
      </Button>
    </ButtonTooltip>
  );

  const content = (() => {
    if (screen.kind === 'new' && savedDirectory) {
      return (
        <NewWorkflowForm
          key={workflowDraftKey(scopeKey, screen.edit)}
          directory={savedDirectory}
          edit={screen.edit}
          form={workflowDraftKey(scopeKey, screen.edit)}
          lead={lead}
          onDone={(sessionId) => {
            const current = useWorkflowPanelStore.getState().screenByScope[scopeKey];
            useWorkflowPanelStore.getState().finishForm(scopeKey, screen.edit, sessionId);
            if (current?.kind === 'new' && current.edit === screen.edit) setScreen(nothingYet ? RUN_SCREEN : screen.edit ? { kind: 'saved', name: screen.edit } : { kind: 'list' });
          }}
        />
      );
    }
    if (nothingYet) return <WorkflowsEmptyState onNew={(preset) => openNew(preset)} />;
    if (savedOnScreen && savedDirectory) {
      return (
        <SavedWorkflowPage
          workflow={savedOnScreen}
          directory={savedDirectory}
          runs={runs.filter((candidate) => workflowOfRun(candidate) === savedOnScreen.name).reverse()}
          titles={titles}
          wide={wide}
          lead={lead}
          onRun={() => runSaved(savedOnScreen)}
          onEdit={() => openNew(null, savedOnScreen.name)}
          onSelectRun={selectRun}
        />
      );
    }
    if (run) {
      return <WorkflowRunView key={run.id} run={run} directory={directory} savedDirectory={savedDirectory} wide={wide} lead={lead} sessionId={sessionId} titles={titles} onRunAgain={(target, detail) => void runAgain(target, detail)} />;
    }
    return null;
  })();

  const navigator = (
    <WorkflowsNavigator
      runs={runs}
      saved={saved}
      titles={titles}
      selection={screen.kind === 'saved' ? { kind: 'saved', name: screen.name } : screen.kind === 'run' && run ? { kind: 'run', runId: run.id } : null}
      actionsAtRest={!wide}
      ownsHeader={!wide}
      touch={isMobile}
      onSelectRun={selectRun}
      onSelectSaved={(name) => setScreen({ kind: 'saved', name })}
      onRunSaved={runSaved}
      onNew={() => openNew(null)}
    />
  );

  return (
    <div ref={measure} className="flex h-full min-h-0">
      {dialog}
      {wide && listShown && !nothingYet ? (
        <ResizableSidebarColumn
          width={sidebarWidth}
          onWidthChange={setSidebarWidth}
          clamp={clampWorkflowsSidebarWidth}
          defaultWidth={DEFAULT_WORKFLOWS_SIDEBAR_WIDTH}
          minWidth={200}
          minContentWidth={400}
          label={t('workflows.panel.nav.resize')}
          className="shadow-[inset_-0.5px_0_0_0_var(--oc-edge-strong)] rtl:shadow-[inset_0.5px_0_0_0_var(--oc-edge-strong)]"
        >
          {navigator}
        </ResizableSidebarColumn>
      ) : null}
      <div className="min-h-0 min-w-0 flex-1">
        {!wide && listShown ? navigator : content}
      </div>
    </div>
  );
};
