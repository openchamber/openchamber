import { cleanup, computed } from "nsh";

import { formatTelemetryDuration } from "@/components/chat/work-status/telemetry";
import { useWorkflowAgentTrail } from "@/components/chat/workflows/workflowAgentTrail";
import { useRunOrigin, useRunTimeLabel, useSessionTitles } from "@/components/chat/workflows/workflowRunLabels";
import { useWorkflowAgentModel, useWorkflowAgentWait, workflowRunLook } from "@/components/chat/workflows/workflowRunPresentation";
import { useHighlightedLines } from "@/components/code/useHighlightedLines";
import { updateDesktopSettings } from "@/lib/persistence";
import {
  answerWorkflowQuestion,
  deleteWorkflowRun,
  fetchWorkflowAgentDetail,
  fetchWorkflowRunDetail,
  rerunWorkflowRun,
  sendWorkflowRunAction,
  startSavedWorkflow,
} from "@/lib/workflows/api";
import type { WorkflowRun, WorkflowRunState } from "@/lib/workflows/model";
import { newWorkflowVisibleText, startNewWorkflowSession } from "@/lib/workflows/newWorkflow";
import type { NewWorkflowPreset } from "@/lib/workflows/newWorkflow";
import { beginDraftSubmission, ownsDraftSubmission, useWorkflowPanelStore } from "@/lib/workflows/panel";
import type { WorkflowPanelScreen } from "@/lib/workflows/panel";
import { useWorkflowProjectScope } from "@/lib/workflows/project";
import { useWorkflowRunDetail } from "@/lib/workflows/runDetail";
import { useReloadSavedAfterSession, useSavedWorkflows, useSavedWorkflowsStore } from "@/lib/workflows/saved";
import { runGroupOf, useProjectWorkflowRuns, useWorkflowRunsStore } from "@/lib/workflows/store";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import type { NewWorkflowFormProps } from "../../ui/new-workflow-form";
import type { I18nKey } from "../../lib/i18n";
import { icons } from "../../ui/icons";
import type { IconName } from "../../ui/icons";
import type { SavedWorkflowPageProps, WorkflowRunLook } from "../../ui/saved-workflow-page";
import type { WorkflowRunViewProps } from "../../ui/workflow-run-view";
import { WorkflowsPanel } from "../../ui/workflows-panel";
import { openChildSession } from "./open-child";
import type { SurfaceProps } from "./types";

const RUN_SCREEN: WorkflowPanelScreen = { kind: "run" };

const enableProps = {
  get allowedByPolicy() { return track(useEnterprisePolicyStore).workflows.enabled; },
  updateDesktopSettings,
  setAgentWorkflowToolEnabled: (enabled: boolean) => useUIStore.getState().setAgentWorkflowToolEnabled(enabled),
};

const panelActions = {
  select: (selectionKey: string, runId: string) => useWorkflowPanelStore.getState().select(selectionKey, runId),
  showScreen: (scopeKey: string, screen: WorkflowPanelScreen) => useWorkflowPanelStore.getState().showScreen(scopeKey, screen),
  openForm: (scopeKey: string, edit: string | null, preset: NewWorkflowPreset | null) => useWorkflowPanelStore.getState().openForm(scopeKey, edit, preset),
  finishForm: (scopeKey: string, edit: string | null, writer: string | null) => useWorkflowPanelStore.getState().finishForm(scopeKey, edit, writer),
  openSession: (sessionId: string, directory: string) => useSessionUIStore.getState().setCurrentSession(sessionId, directory),
};

const loadSavedWorkflows = async (directory: string) => {
  await useSavedWorkflowsStore.getState().load(directory);
  return useSavedWorkflowsStore.getState().byDirectory[directory] ?? [];
};

const startWriterSession: NonNullable<NewWorkflowFormProps["startNewWorkflowSession"]> = (request, sender, labels, title) =>
  startNewWorkflowSession(request, { ...sender, agent: sender.agent, variant: sender.variant }, newWorkflowVisibleText(request, labels), title);

const removeRun = async (run: WorkflowRun) => {
  await deleteWorkflowRun(run);
  useWorkflowRunsStore.getState().remove(runGroupOf(run), run.id);
};

const SAVED_REFRESH_MS = 60_000;

const refreshSavedWorkflows = (directory: string) => {
  const load = () => void useSavedWorkflowsStore.getState().load(directory);
  load();
  const timer = setInterval(load, SAVED_REFRESH_MS);
  cleanup(() => clearInterval(timer));
};

const isIconName = (name: string): name is IconName => Object.hasOwn(icons, name);

const isRunStateKey = (key: string): key is Extract<I18nKey, `chat.workflow.state.${string}`> => key.startsWith("chat.workflow.state.");

const runLook = (state: WorkflowRunState): WorkflowRunLook | null => {
  const { icon, color, labelKey } = workflowRunLook(state);
  if (!isIconName(icon) || !isRunStateKey(labelKey)) return null;
  return color ? { icon, color, labelKey } : { icon, labelKey };
};

const highlightScript = (source: string) => useHighlightedLines(source, "javascript");

export function WorkflowsSurface(props: SurfaceProps & { onLeave?: () => void }) {
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const scope = useHook(() => useWorkflowProjectScope(props.directory));
  const thenReloadRuns = <A extends unknown[], R>(action: (...args: A) => Promise<R>) => async (...args: A): Promise<R> => {
    const started = scope();
    const result = await action(...args);
    if (started) void useWorkflowRunsStore.getState().loadDirectory(started.directories);
    return result;
  };
  const startAndReload = thenReloadRuns(startSavedWorkflow);
  const rerunAndReload = thenReloadRuns(rerunWorkflowRun);
  const actAndReload = thenReloadRuns(sendWorkflowRunAction);
  const answerAndReload = thenReloadRuns(answerWorkflowQuestion);
  const savedDirectory = computed(() => scope()?.savedDirectory ?? null);
  const runs = useHook(() => useProjectWorkflowRuns(scope()));
  const saved = useHook(() => useSavedWorkflows(savedDirectory()));
  const titles = useHook(() => useSessionTitles(runs()));
  const origin = useHook(() => useRunOrigin(titles()));
  const timeLabel = useHook(() => useRunTimeLabel());
  const selectionKey = () => sessionId() ?? `directory:${props.directory ?? ""}`;
  const scopeKey = () => savedDirectory() ?? props.directory ?? "";
  const selectedId = select(useWorkflowPanelStore, (state) => state.selectedBySession[selectionKey()]);
  const screen = select(useWorkflowPanelStore, (state) => state.screenByScope[scopeKey()] ?? RUN_SCREEN);
  const revealed = select(useWorkflowPanelStore, (state) => state.revealed);
  const writer = select(useWorkflowPanelStore, (state) => state.writerByScope[scopeKey()] ?? null);
  useHook(() => useReloadSavedAfterSession(writer(), savedDirectory()));

  const openChild = (childId: string, label: string, childDirectory: string) => {
    openChildSession(props.directory, childId, label, childDirectory);
    if (useUIStore.getState().isMobile) props.onLeave?.();
  };

  const formProps = (form: string): Partial<NewWorkflowFormProps> => {
    return {
      get draft() { return track(useWorkflowPanelStore).draftByForm[form]; },
      patchDraft: (change) => useWorkflowPanelStore.getState().patchDraft(form, change),
      beginDraftSubmission: () => beginDraftSubmission(form),
      ownsDraftSubmission: (submission: number) => ownsDraftSubmission(form, submission),
      startNewWorkflowSession: startWriterSession,
    };
  };

  const runViewProps = (shown: WorkflowRun): Partial<WorkflowRunViewProps> => {
    const run = () => runs().find(({ id }) => id === shown.id) ?? shown;
    return {
      get originLabel() { return origin()(run()); },
      get createdLabel() { return timeLabel()(run().createdAt); },
      get durationLabel() {
        const { startedAt, endedAt } = run();
        return startedAt !== undefined && endedAt !== undefined ? formatTelemetryDuration(endedAt - startedAt) : null;
      },
      sendWorkflowRunAction: actAndReload,
      deleteWorkflowRun: removeRun,
      onOpenOwner: (ownerId: string, runId: string) => useWorkflowPanelStore.getState().select(ownerId, runId),
      workflowRunDetail: useWorkflowRunDetail,
      highlightLines: highlightScript,
      agentsViewProps: {
        fetchAgentDetail: fetchWorkflowAgentDetail,
        agentWait: useWorkflowAgentWait,
        agentModel: useWorkflowAgentModel,
        openChildSession: openChild,
        answerWorkflowQuestion: answerAndReload,
      },
      liveColumnProps: {
        trailFor: useWorkflowAgentTrail,
        waitFor: useWorkflowAgentWait,
        modelFor: useWorkflowAgentModel,
        openChildSession: openChild,
        fetchAgentDetail: fetchWorkflowAgentDetail,
      },
    };
  };

  const savedPageProps: Partial<SavedWorkflowPageProps> = {
    runTimeLabel: (at: number) => timeLabel()(at),
    runOrigin: (run: WorkflowRun) => origin()(run),
    formatDuration: formatTelemetryDuration,
    workflowRunLook: runLook,
    refreshSavedWorkflows,
  };

  return (
    <WorkflowsPanel
      testID={props.testID}
      enableProps={enableProps}
      directory={props.directory}
      sessionId={sessionId()}
      savedDirectory={savedDirectory()}
      runs={runs()}
      saved={saved()}
      titles={titles()}
      selectedId={selectedId()}
      screen={screen()}
      revealed={revealed()}
      actions={panelActions}
      formProps={formProps}
      runViewProps={runViewProps}
      savedPageProps={savedPageProps}
      startSavedWorkflow={startAndReload}
      rerunWorkflowRun={rerunAndReload}
      fetchWorkflowRunDetail={fetchWorkflowRunDetail}
      loadSavedWorkflows={loadSavedWorkflows}
    />
  );
}
