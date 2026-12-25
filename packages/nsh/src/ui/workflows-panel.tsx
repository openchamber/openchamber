import { cleanup, computed, signal, Text, untracked, View } from "nsh";

import type { SessionTitles } from "@/components/chat/workflows/workflowRunLabels";
import type { fetchWorkflowRunDetail, rerunWorkflowRun, SavedWorkflow, startSavedWorkflow } from "@/lib/workflows/api";
import type { WorkflowArgs } from "@/lib/workflows/args";
import { selectWorkflowsShown } from "@/lib/workflows/availability";
import type { WorkflowRun, WorkflowRunDetail } from "@/lib/workflows/model";
import { workflowOfRun } from "@/lib/workflows/navigation";
import type { NewWorkflowPreset } from "@/lib/workflows/newWorkflow";
import type { WorkflowPanelScreen } from "@/lib/workflows/panel";
import { clampWorkflowsSidebarWidth, DEFAULT_WORKFLOWS_SIDEBAR_WIDTH, useUIStore } from "@/stores/useUIStore";

import { t } from "../lib/i18n";
import { select } from "../state/bind";
import { Button } from "./button";
import { Icon } from "./icon";
import { NewWorkflowForm } from "./new-workflow-form";
import type { NewWorkflowFormProps } from "./new-workflow-form";
import { ResizableSidebarColumn } from "./resizable-sidebar-column";
import { rowTooltip } from "./row-tooltip";
import { SavedWorkflowPage } from "./saved-workflow-page";
import type { SavedWorkflowPageProps } from "./saved-workflow-page";
import { WorkflowRunDialog } from "./workflow-run-dialog";
import type { WorkflowRunRequest } from "./workflow-run-dialog";
import { WorkflowRunView } from "./workflow-run-view";
import type { WorkflowRunViewProps } from "./workflow-run-view";
import { WorkflowsNavigator } from "./workflows-navigator";
import { WorkflowsEmptyState, WorkflowsEnableState } from "./workflows-start-screens";
import type { WorkflowsEnableStateProps } from "./workflows-start-screens";
import { TooltipView } from "./tooltip";

type PanelActions = {
  select: (selectionKey: string, runId: string) => void;
  showScreen: (scopeKey: string, screen: WorkflowPanelScreen) => void;
  openForm: (scopeKey: string, edit: string | null, preset: NewWorkflowPreset | null) => void;
  finishForm: (scopeKey: string, edit: string | null, writer: string | null) => void;
  openSession: (sessionId: string, directory: string) => void;
};

export type WorkflowsPanelProps = {
  directory: string | null;
  shown?: boolean;
  enableProps?: Omit<WorkflowsEnableStateProps, "testID">;
  isMobile?: boolean;
  sessionId?: string | null;
  savedDirectory?: string | null;
  runs?: WorkflowRun[];
  saved?: SavedWorkflow[];
  selectedId?: string;
  screen?: WorkflowPanelScreen;
  revealed?: number;
  titles?: SessionTitles;
  actions?: PanelActions;
  formProps?: (form: string) => Partial<Pick<NewWorkflowFormProps, "draft" | "patchDraft" | "beginDraftSubmission" | "ownsDraftSubmission" | "startNewWorkflowSession">>;
  savedPageProps?: Pick<SavedWorkflowPageProps, "runTimeLabel" | "runOrigin" | "formatDuration" | "workflowRunLook" | "refreshSavedWorkflows">;
  runViewProps?: (run: WorkflowRun) => Omit<WorkflowRunViewProps, "run" | "directory" | "savedDirectory" | "wide" | "lead" | "sessionId" | "titles" | "onRunAgain" | "revealed" | "testID">;
  startSavedWorkflow?: typeof startSavedWorkflow;
  rerunWorkflowRun?: typeof rerunWorkflowRun;
  fetchWorkflowRunDetail?: typeof fetchWorkflowRunDetail;
  loadSavedWorkflows?: (directory: string) => Promise<SavedWorkflow[]>;
  initialSidebarOpen?: boolean;
  testID?: string;
};

const RUN_SCREEN: WorkflowPanelScreen = { kind: "run" };
const EMPTY_RUNS: WorkflowRun[] = [];
const EMPTY_SAVED: SavedWorkflow[] = [];
const NO_TITLES: SessionTitles = () => ({ deleted: false, title: undefined });

function WorkflowsPanelBody(props: WorkflowsPanelProps) {
  const wideEnough = signal(false);
  const panelWidth = signal(0);
  const sidebarOpen = signal(props.initialSidebarOpen ?? true);
  const request = signal<WorkflowRunRequest | null>(null);
  const sidebarWidth = select(useUIStore, (state) => state.workflowsSidebarWidth);
  const uiMobile = select(useUIStore, (state) => state.isMobile);
  const mobile = () => props.isMobile ?? uiMobile();
  const wide = () => !mobile() && wideEnough();
  const scopeKey = () => props.savedDirectory ?? props.directory ?? "";
  const selectionKey = () => props.sessionId ?? `directory:${props.directory ?? ""}`;
  const runs = () => props.runs ?? EMPTY_RUNS;
  const saved = () => props.saved ?? EMPTY_SAVED;
  const screen = () => props.screen ?? RUN_SCREEN;
  const nothingYet = computed(() => runs().length === 0 && saved().length === 0);
  const run = computed(() => {
    const available = runs();
    const session = props.sessionId;
    return available.find(({ id }) => id === props.selectedId)
      ?? available.findLast((candidate) => candidate.parentSessionId && candidate.parentSessionId === session)
      ?? available.at(-1) ?? null;
  });
  const runId = computed(() => run()?.id ?? null);
  const savedWorkflow = computed(() => {
    const current = screen();
    return current.kind === "saved" ? saved().find(({ name }) => name === current.name) ?? null : null;
  });
  const savedName = computed(() => savedWorkflow()?.name ?? null);
  const titles = () => props.titles ?? NO_TITLES;
  const id = (part: string) => props.testID ? `${props.testID}-${part}` : undefined;
  const setScreen = (next: WorkflowPanelScreen) => props.actions?.showScreen(scopeKey(), next);
  let generation = 0;
  cleanup(() => { generation += 1; });

  const selectRun = (runId: string) => {
    props.actions?.select(selectionKey(), runId);
    setScreen(RUN_SCREEN);
  };
  const openNew = (preset: NewWorkflowPreset | null, edit: string | null = null) => props.actions?.openForm(scopeKey(), edit, preset);
  const runSaved = (workflow: SavedWorkflow) => {
    const { directory, savedDirectory, sessionId = null, startSavedWorkflow: start } = props;
    if (!directory || !savedDirectory || !start) return;
    const selection = selectionKey();
    const scope = scopeKey();
    generation += 1;
    request.set({
      title: t("workflows.panel.saved.confirmTitle", { name: workflow.name }),
      notes: [t(sessionId ? "workflows.panel.saved.confirmHere" : "workflows.panel.saved.confirmNew")],
      spec: workflow.args ?? null,
      run: async (args: WorkflowArgs | undefined) => {
        const started = await start({ directory, scriptDirectory: savedDirectory, sessionId, name: workflow.name, args });
        props.actions?.select(sessionId ? selection : started.sessionId, started.runId);
        if (scopeKey() !== scope || selectionKey() !== selection) return;
        if (!sessionId) props.actions?.openSession(started.sessionId, directory);
        props.actions?.showScreen(scope, RUN_SCREEN);
      },
    });
  };
  const runAgain = async (target: WorkflowRun, known: WorkflowRunDetail | null) => {
    const rerun = props.rerunWorkflowRun;
    if (!rerun) return;
    const savedDirectory = props.savedDirectory ?? null;
    const selection = selectionKey();
    const scope = scopeKey();
    const own = ++generation;
    const [detail, refreshed] = await Promise.all([
      props.fetchWorkflowRunDetail?.(target, savedDirectory).catch(() => known) ?? known,
      savedDirectory ? props.loadSavedWorkflows?.(savedDirectory).catch(() => null) : undefined,
    ]);
    if (own !== generation || scope !== scopeKey() || selection !== selectionKey()) return;
    const file = detail?.saved;
    const version = !file ? t("workflows.panel.runDialog.versionScript")
      : file.status === "same" ? t("workflows.panel.runDialog.versionSame", { path: file.path })
        : file.status === "changed" ? t("workflows.panel.runDialog.versionChanged", { path: file.path })
          : t("workflows.panel.runDialog.versionMissing", { path: file.path });
    const workflow = file && file.status !== "missing" && savedDirectory ? (refreshed ?? saved()).find(({ name }) => name === file.name) : undefined;
    request.set({
      title: t("workflows.panel.runDialog.againTitle", { name: target.name }),
      notes: [version, t(target.parentSessionId ? "workflows.panel.runDialog.againSession" : "workflows.panel.runDialog.againOwnerless")],
      spec: workflow?.args ?? null,
      from: detail?.args,
      run: async (args: WorkflowArgs | undefined) => {
        const started = await rerun(target, { scriptDirectory: savedDirectory, args });
        props.actions?.select(selection, started.runId);
        if (scopeKey() === scope && selectionKey() === selection) props.actions?.showScreen(scope, RUN_SCREEN);
      },
    });
  };
  const lead = () => {
    if (!wide() && nothingYet() && screen().kind !== "new") return null;
    const label = t(wide() ? sidebarOpen() ? "workflows.panel.nav.hideList" : "workflows.panel.nav.showList" : "workflows.panel.nav.back");
    return (
      <TooltipView class="shrink-0" tooltip={rowTooltip(<Text>{label}</Text>, { side: "bottom" })}>
        <Button
          testID={id("lead")}
          size="sm"
          variant="ghost"
          pressed={wide() ? sidebarOpen() : undefined}
          accessibilityLabel={label}
          class={wide() ? "text-oc-quiet-icon focus-visible:ring-2 focus-visible:ring-ring" : "focus-visible:ring-2 focus-visible:ring-ring"}
          onPress={() => wide() ? sidebarOpen.set(!sidebarOpen()) : setScreen(nothingYet() ? RUN_SCREEN : { kind: "list" })}
        >
          <Icon name={wide() ? "layout-left" : "arrow-left"} class="size-4" />
        </Button>
      </TooltipView>
    );
  };
  const listShown = () => {
    const kind = screen().kind;
    return wide() ? sidebarOpen() || (kind === "list" && !runId())
      : kind === "list" || (kind === "run" && !runId() && !nothingYet());
  };
  const selection = () => {
    const current = screen();
    const activeRun = runId();
    return current.kind === "saved" ? { kind: "saved" as const, name: current.name } : current.kind === "run" && activeRun ? { kind: "run" as const, runId: activeRun } : null;
  };
  const navigator = () => {
    return (
      <WorkflowsNavigator
        testID={id("navigator")}
        runs={runs()}
        saved={saved()}
        titles={titles()}
        selection={selection()}
        actionsAtRest={!wide()}
        ownsHeader={!wide()}
        touch={mobile()}
        onSelectRun={selectRun}
        onSelectSaved={(name: string) => setScreen({ kind: "saved", name })}
        onRunSaved={runSaved}
        onNew={() => openNew(null)}
      />
    );
  };
  const content = () => {
    const current = screen();
    const { savedDirectory, directory, sessionId = null } = props;
    if (current.kind === "new" && savedDirectory) {
      const owner = scopeKey();
      const form = `${owner}\n${current.edit ?? ""}`;
      return (
        <NewWorkflowForm
          {...props.formProps?.(form)}
          testID={id("form")}
          directory={savedDirectory}
          edit={current.edit}
          form={form}
          lead={lead}
          onDone={(writer: string | null) => {
            props.actions?.finishForm(owner, current.edit, writer);
            const latest = screen();
            if (scopeKey() === owner && latest.kind === "new" && latest.edit === current.edit) {
              setScreen(nothingYet() ? RUN_SCREEN : current.edit ? { kind: "saved", name: current.edit } : { kind: "list" });
            }
          }}
        />
      );
    }
    if (nothingYet()) return <WorkflowsEmptyState testID={id("empty")} onNew={openNew} />;
    const name = savedName();
    const found = name ? untracked(savedWorkflow) : null;
    if (name && found && savedDirectory) {
      const workflow = () => savedWorkflow() ?? found;
      return (
        <SavedWorkflowPage
          {...props.savedPageProps}
          testID={id("saved")}
          workflow={workflow()}
          directory={savedDirectory}
          runs={runs().filter((candidate) => workflowOfRun(candidate) === name).reverse()}
          titles={titles()}
          wide={wide()}
          lead={lead}
          onRun={() => runSaved(workflow())}
          onEdit={() => openNew(null, name)}
          onSelectRun={selectRun}
        />
      );
    }
    const active = runId() ? untracked(run) : null;
    return active ? (
      <WorkflowRunView
        {...props.runViewProps?.(active)}
        testID={id("run")}
        run={run() ?? active}
        directory={directory}
        savedDirectory={savedDirectory ?? null}
        wide={wide()}
        lead={lead}
        sessionId={sessionId}
        titles={titles()}
        revealed={props.revealed}
        onRunAgain={(target: WorkflowRun, detail: WorkflowRunDetail | null) => { void runAgain(target, detail); }}
      />
    ) : null;
  };
  return (
    <View
      testID={props.testID}
      class="h-full min-h-0 flex-row"
      onLayout={({ bounds }) => {
        const width = bounds.size.width;
        panelWidth.set(width);
        if (width >= 680) wideEnough.set(true);
        else if (width < 640) wideEnough.set(false);
      }}
    >
      <WorkflowRunDialog testID={id("request")} request={request()} onClose={() => request.set(null)} />
      {() => wide() && listShown() && !nothingYet() ? (
        <ResizableSidebarColumn
          testID={id("sidebar")}
          gripTestID={id("resize")}
          width={sidebarWidth()}
          containerWidth={panelWidth()}
          onWidthChange={useUIStore.getState().setWorkflowsSidebarWidth}
          clamp={clampWorkflowsSidebarWidth}
          defaultWidth={DEFAULT_WORKFLOWS_SIDEBAR_WIDTH}
          minWidth={200}
          minContentWidth={400}
          label={t("workflows.panel.nav.resize")}
          class="border-e-[0.5px] border-oc-edge-strong"
        >
          {navigator}
        </ResizableSidebarColumn>
      ) : null}
      <View class="min-h-0 min-w-0 flex-1">{() => !wide() && listShown() ? navigator() : content()}</View>
    </View>
  );
}

export function WorkflowsPanel(props: WorkflowsPanelProps) {
  const shown = select(useUIStore, selectWorkflowsShown);
  return () => props.shown ?? shown()
    ? <WorkflowsPanelBody {...props} />
    : <View testID={props.testID} class="h-full min-h-0"><WorkflowsEnableState
      allowedByPolicy={props.enableProps?.allowedByPolicy}
      updateDesktopSettings={props.enableProps?.updateDesktopSettings}
      setAgentWorkflowToolEnabled={props.enableProps?.setAgentWorkflowToolEnabled}
    /></View>;
}
