import { cleanup, computed, effect, Scroll, signal, Text, untracked, View } from "nsh";
import type { ScrollRef, ViewRef } from "nsh";

import { sortTodosWithCompletedLast } from "@/components/session/project-context/todoList";
import type { useProjectTodoSend } from "@/components/session/project-context/useProjectTodoSend";
import { countHighlightedMemories, memoryViewKey } from "@/lib/agentMemoryBadges";
import type { AgentMemoryEntry } from "@/lib/agentMemoryApi";
import type { ProjectContextData, ProjectRef, ProjectTodoChange, ProjectTodoItem } from "@/lib/projectContextApi";
import { createProjectIdFromPath } from "@/lib/projectId";
import { matchesRankQuery } from "@/lib/search/fuzzySearch";
import { useUIStore } from "@/stores/useUIStore";
import type { TodoSendExecution } from "@/components/session/todoSendExecution";

import { lazyScreen } from "../app/lazy-screen";
import { Button } from "./button";
import { ContextPanelHeaderSlotProvider, ContextPanelHeaderToolbar } from "./context-panel-header-slot";
import { Icon } from "./icon";
import { KnowledgeEntryRefs } from "./knowledge-card";
import { KnowledgeBackButton } from "./knowledge-entry-view";
import { KnowledgeSearchBar } from "./knowledge-search-bar";
import { KnowledgeSplit } from "./knowledge-split";
import { MemorySection } from "./memory-section";
import type { MemorySectionProps } from "./memory-section";
import { splitNoteTitle } from "@/components/session/project-context/knowledgeFormat";
import { NotesSection } from "./notes-section";
import type { NotesSectionProps } from "./notes-section";
import { isPlanPendingDelete, PlanActions } from "./plan-actions";
import { planSendHost } from "./plan-send";
import { PlansSection } from "./plans-section";
import type { PlansSectionProps } from "./plans-section";
import { ScrollableOverlay } from "./scrollable-overlay";
import { toast } from "./toast";
import { TodoSendDialog } from "./todo-send-dialog";
import { TodosSection } from "./todos-section";
import { Tooltip } from "./tooltip";
import { TooltipPressable } from "./tooltip-hold";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { t } from "../lib/i18n";
import { NumberFormat } from "../lib/i18n/intl";
import { select } from "../state/bind";
import { phoneSurface } from "../host/phone-surface";

const SavedPlanView = lazyScreen(() => import("./saved-plan-view").then((module) => module.SavedPlanView));

const TABS = ["notes", "todos", "plans", "memory"] as const;
export type KnowledgeTab = (typeof TABS)[number];
export type KnowledgeContext = ProjectContextData & { loading: boolean; loaded: boolean; error: string | null };
type PlanTarget = { id: string; title: string; projectRef: ProjectRef };
type OpenEntry = { section: KnowledgeTab; id: string };

export type ProjectNotesTodoPanelProps = {
  projectRef: ProjectRef | null;
  executionDirectory?: string;
  visible?: boolean;
  projectLabel?: string | null;
  canCreateWorktree?: boolean;
  onActionComplete?: () => void;
  onOpenPlan?: (plan: PlanTarget) => void;
  class?: string;
  testID?: string;
  inPanelHeader?: boolean;
  contextEntry?: KnowledgeContext;
  noteActions?: Pick<NotesSectionProps, "createNote" | "saveNoteBody" | "deleteNote" | "getProjectError" | "pendingDeletes" | "scheduleDelete" | "openSessionLink">;
  planActions?: Pick<PlansSectionProps, "createPlan" | "refreshPlans" | "readPlanImport">;
  memoryActions?: Pick<MemorySectionProps, "memory" | "deleteEntry" | "saveEntry" | "undoDream" | "isPendingDelete" | "scheduleDelete" | "startMemoryTidy" | "startMemoryToDocs">;
  observe?: (project: ProjectRef) => () => void;
  saveTodos?: (project: ProjectRef, todos: ProjectTodoItem[], change?: ProjectTodoChange) => Promise<boolean>;
  globalMemory?: AgentMemoryEntry[];
  projectMemory?: AgentMemoryEntry[];
  memoryDisabledByServer?: boolean;
  isPendingDelete?: (section: "notes" | "plans" | "memory", id: string, scope?: "global" | "project") => boolean;
  pinnedNoteIds?: ReadonlySet<string>;
  pinnedPlanIds?: ReadonlySet<string>;
  toggleSessionPin?: (kind: "note" | "plan", id: string, pinned: boolean) => Promise<boolean>;
  send?: ReturnType<typeof useProjectTodoSend>;
  focusEntry?: (entry: OpenEntry) => void;
};

const EMPTY: KnowledgeContext = { notes: [], todos: [], plans: [], sharedPlansDir: null, sharedPlansError: null, notesTodosStore: null, loading: false, loaded: false, error: null };
const NO_PINS: ReadonlySet<string> = new Set();
const META = "text-[12.5px] leading-[18px]";
const MICRO = "text-[12px] leading-[17px]";
const SECTIONS = {
  notes: { icon: "sticky-note", label: "rightSidebar.contextNotesTodo.tabs.notes", tooltip: "contextTooltips.workspace.section.notes" },
  todos: { icon: "checkbox-circle", label: "rightSidebar.contextNotesTodo.tabs.todos", tooltip: "contextTooltips.workspace.section.todos" },
  plans: { icon: "file-text", label: "rightSidebar.contextNotesTodo.tabs.plans", tooltip: "contextTooltips.workspace.section.plans" },
  memory: { icon: "brain-4", label: "rightSidebar.contextNotesTodo.tabs.memory", tooltip: "contextTooltips.workspace.section.memory" },
} as const;

export function ProjectNotesTodoPanel(props: ProjectNotesTodoPanelProps) {
  const storedTab = select(useUIStore, (state) => state.projectContextTab);
  const memoryEnabled = select(useUIStore, (state) => state.agentMemoryFeatureAvailable && state.agentMemoryToolEnabled);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const viewedAt = select(useUIStore, (state) => state.agentMemoryViewedAt);
  const planRequest = select(useUIStore, (state) => state.projectKnowledgePlanRequest);
  const width = signal(0);
  const navWidth = signal(0);
  const fullWidth = signal(0);
  const activeOnlyWidth = signal(0);
  const query = signal("");
  const searchOpen = signal(false);
  const searchFocus = signal(0);
  const openEntry = signal<OpenEntry | null>(null);
  const planGeneration = signal(0);
  const contextId = computed(() => createProjectIdFromPath(props.projectRef?.path.trim() ?? ""));
  const memoryVisible = () => memoryEnabled() && !props.memoryDisabledByServer;
  const activeTab = computed((): KnowledgeTab => {
    const tab = storedTab();
    return TABS.find((id) => id === tab && (id !== "memory" || memoryVisible())) ?? "notes";
  });
  const switchTab = (tab: KnowledgeTab) => useUIStore.getState().setProjectContextTab(tab);
  const entry = () => props.contextEntry ?? EMPTY;
  const memory = (scope: "global" | "project") => (scope === "global" ? props.globalMemory : props.projectMemory) ?? [];
  const count = (section: KnowledgeTab) => {
    const q = query();
    switch (section) {
      case "notes": return entry().notes.filter((item) => !props.isPendingDelete?.(section, item.id) && matchesRankQuery([item.body], q)).length;
      case "todos": return entry().todos.filter((item) => matchesRankQuery([item.text], q)).length;
      case "plans": return entry().plans.filter((item) => !props.isPendingDelete?.(section, item.id) && matchesRankQuery([item.title], q)).length;
      case "memory": return (["global", "project"] as const).reduce((sum, scope) => sum + memory(scope).filter((item) => !props.isPendingDelete?.(section, item.id, scope) && matchesRankQuery([item.title, item.body], q)).length, 0);
    }
  };
  const openIdIn = (section: KnowledgeTab) => {
    const current = openEntry();
    return current?.section === section && activeTab() === section ? current.id : null;
  };
  const entryRefs = new Map<string, ViewRef>();
  const registerEntry = (id: string, ref: ViewRef | null) => {
    if (ref) entryRefs.set(id, ref);
    else entryRefs.delete(id);
  };
  const closeSearch = () => { searchOpen.set(false); query.set(""); };
  let scrollRef: ScrollRef | undefined;
  let scrollTop = 0;
  let returnPoint: (OpenEntry & { top: number }) | null = null;
  const open = (section: KnowledgeTab, id: string | null) => {
    if (id) returnPoint = { section, id, top: scrollTop };
    openEntry.set(id ? { section, id } : null);
  };
  const back = () => openEntry.set(null);
  const part = (suffix: string) => props.testID ? `${props.testID}-${suffix}` : undefined;

  effect(() => {
    const project = props.projectRef;
    if (project && props.visible !== false) return props.observe?.(project);
  });
  effect(() => {
    void contextId();
    untracked(() => { returnPoint = null; back(); closeSearch(); });
  });
  effect(() => {
    const tab = activeTab();
    if (untracked(openEntry)?.section !== tab) back();
  });
  effect(() => {
    const request = planRequest();
    if (request && request.projectContextId === contextId() && activeTab() === "plans") {
      useUIStore.getState().clearProjectKnowledgePlanRequest();
      open("plans", request.planId);
    }
  });
  effect(() => {
    const tab = activeTab();
    if (!returnPoint || openIdIn(tab)) return;
    const point = returnPoint;
    returnPoint = null;
    if (point.section !== tab) return;
    queueMicrotask(() => {
      scrollRef?.scrollTo({ y: point.top, animated: false });
      if (props.focusEntry) props.focusEntry(point);
      else entryRefs.get(point.id)?.focus();
    });
  });
  let followed = "";
  effect(() => {
    const trimmed = query().trim().toLowerCase();
    if (followed === trimmed) return;
    followed = trimmed;
    if (!trimmed || count(activeTab()) > 0) return;
    const next = TABS.find((tab) => (tab !== "memory" || memoryVisible()) && count(tab) > 0);
    if (next) switchTab(next);
  });
  let lastError: string | null = null;
  let lastSharedError: string | null = null;
  effect(() => {
    const { error, loaded, sharedPlansError } = entry();
    if (sharedPlansError && sharedPlansError !== lastSharedError) toast.error(t("rightSidebar.contextNotesTodo.toast.loadSharedPlansFailed"), { description: sharedPlansError });
    if (error && error !== lastError && !loaded) toast.error(t("rightSidebar.contextNotesTodo.toast.loadNotesFailed"));
    lastSharedError = sharedPlansError;
    lastError = error;
  });

  const persist = (todos: ProjectTodoItem[], change?: ProjectTodoChange) => {
    if (props.projectRef && props.saveTodos) void props.saveTodos(props.projectRef, todos, change).then((saved) => {
      if (!saved) toast.error(t("rightSidebar.contextNotesTodo.toast.saveNotesFailed"));
    });
  };
  const openPlan = (plan: PlanTarget) => {
    if (props.onOpenPlan) props.onOpenPlan(plan);
    else open("plans", plan.id);
  };
  const fromTodo = (id: string) => {
    const projectRef = props.projectRef;
    const plan = entry().plans.find((item) => item.id === id);
    if (!plan || !projectRef) return;
    if (!props.onOpenPlan) switchTab("plans");
    openPlan({ id, title: plan.title, projectRef });
  };
  const moved = (projectId: string, previousId: string, movedId: string) => {
    if (projectId !== contextId() || openIdIn("plans") !== previousId) return;
    openEntry.set({ section: "plans", id: movedId });
    planGeneration.set(untracked(planGeneration) + 1);
  };
  const pin = (kind: "note" | "plan", id: string, pinned: boolean) => props.toggleSessionPin?.(kind, id, pinned) ?? Promise.resolve(false);

  const renderTab = (id: KnowledgeTab, showLabel: () => boolean, interactive: boolean) => {
    const active = () => activeTab() === id;
    const spec = SECTIONS[id];
    const number = computed(() => new NumberFormat("en", { useGrouping: false }).format(count(id)));
    const label = () => t(spec.label);
    const highlighted = () => id === "memory" ? unseen() : 0;
    const unseenTitle = () => highlighted() ? t("rightSidebar.contextNotesTodo.memory.unseenTitle", { count: highlighted() }) : "";
    const tab = (
      <TooltipPressable testID={interactive ? part(`tab-${id}`) : undefined} role={interactive ? "button" : undefined} focusable={interactive}
        accessibilityLabel={interactive ? [label(), number(), unseenTitle()].filter(Boolean).join(" ") : undefined} accessibilityState={{ selected: active() }}
        onPress={interactive ? () => switchTab(id) : undefined}
        class={`shrink-0 flex-row items-center gap-1.5 rounded-md px-2 focus-visible:ring-2 focus-visible:ring-ring ${phoneSurface() ? "h-9 min-w-9" : "h-7"} ${active() ? "bg-interactive-selection text-interactive-selection-foreground" : "text-muted-foreground transition-colors hover:text-foreground"}`}>
        <Icon name={spec.icon} class="size-3.5" />
        {showLabel() ? <Text class={`whitespace-nowrap ${phoneSurface() ? "text-[16px] leading-[23px]" : META}`}>{label()}</Text> : null}
        <Text class={`${phoneSurface() ? "text-[16px] leading-[23px]" : MICRO} opacity-70`}>{number()}</Text>
        {highlighted() > 0 ? <Text accessibilityLabel={unseenTitle()} class={`rounded-full bg-status-success/15 px-1 ${MICRO} font-medium leading-4 text-status-success-text`}>{`+${highlighted()}`}</Text> : null}
      </TooltipPressable>
    );
    return interactive ? <Tooltip content={<View><Text>{t(spec.tooltip)}</Text>{highlighted() ? <Text class="text-muted-foreground">{unseenTitle()}</Text> : null}</View>} side="bottom" sideOffset={6}>{tab}</Tooltip> : tab;
  };

  const planMenus = PlanActions(moved);
  const planItems = computed(() => {
    const project = props.projectRef;
    return new Map(project ? entry().plans.map((plan) => [plan.id, planMenus.actionsFor(project, plan)]) : []);
  });
  const pendingPlanIds = computed(() => {
    const project = props.projectRef;
    return new Set(project ? entry().plans.filter((plan) => isPlanPendingDelete(project, plan.id)).map((plan) => plan.id) : []);
  });
  const sortedTodos = computed(() => sortTodosWithCompletedLast(entry().todos));
  const visibleTabs = computed(() => memoryVisible() ? TABS : TABS.filter((id) => id !== "memory"));
  const wide = computed(() => !isMobile() && width() >= 1040);
  const split = computed(() => wide() && activeTab() !== "todos");
  const entryOpen = computed(() => openIdIn(activeTab()) !== null);
  const openPlanId = computed(() => openIdIn("plans"));
  const disabled = () => entry().loading && !entry().loaded;
  const projectPath = () => props.projectRef?.path ?? "";
  const searchLabel = () => t("rightSidebar.contextNotesTodo.search.placeholderInProject", { project: props.projectLabel?.trim() || projectPath().split("/").filter(Boolean).at(-1) || projectPath() });
  const unseen = computed(() => countHighlightedMemories(memory("global"), viewedAt()[memoryViewKey("global", null)] ?? 0)
    + countHighlightedMemories(memory("project"), viewedAt()[memoryViewKey("project", projectPath())] ?? 0));
  const labels = computed(() => fullWidth() <= navWidth() ? "all" : activeOnlyWidth() <= navWidth() ? "active" : "none");

  const toolbar = () => (
    <View class="relative min-w-0 flex-1 flex-row items-center gap-1 pe-1">
      <Scroll horizontal class="min-w-0 flex-1" accessibilityLabel={t("rightSidebar.contextNotesTodo.sections.label")} onLayout={({ bounds }) => navWidth.set(bounds.size.width)}>
        <View class="flex-row items-center gap-1">{visibleTabs().map((id) => renderTab(id, () => activeTab() === id ? labels() !== "none" : !isMobile() && labels() === "all", true))}</View>
      </Scroll>
      <View accessibilityElementsHidden class="pointer-events-none absolute start-0 top-0 h-0 w-0 overflow-hidden opacity-0">
        <View class="w-max flex-row items-center gap-1" onLayout={({ bounds }) => fullWidth.set(bounds.size.width)}>{visibleTabs().map((id) => renderTab(id, () => true, false))}</View>
        <View class="w-max flex-row items-center gap-1" onLayout={({ bounds }) => activeOnlyWidth.set(bounds.size.width)}>{visibleTabs().map((id) => renderTab(id, () => id === activeTab(), false))}</View>
      </View>
      <Tooltip side="bottom" sideOffset={6} content={searchOpen() ? t("chat.search.close") : searchLabel()}>
        <Button testID={part("search")} variant="ghost" size="sm" class={`size-7 shrink-0 p-0 ${searchOpen() ? "bg-interactive-selection text-interactive-selection-foreground" : ""}`}
          accessibilityLabel={searchLabel()} pressed={searchOpen()} onPress={() => {
            if (untracked(searchOpen)) closeSearch();
            else { searchOpen.set(true); searchFocus.set(untracked(searchFocus) + 1); }
          }}><Icon name="search" class="size-4" /></Button>
      </Tooltip>
    </View>
  );
  const plansList = (projectRef: ProjectRef) => <PlansSection {...props.planActions} testID={part("plans")} projectRef={projectRef} plans={entry().plans} query={query()} pinnedPlanIds={props.pinnedPlanIds ?? NO_PINS}
    planActions={planItems()} movingPlanId={planMenus.movingPlanId()} pendingPlanIds={pendingPlanIds()} getProjectError={props.noteActions?.getProjectError}
    onTogglePinned={(id: string, pinned: boolean) => pin("plan", id, pinned)} selectedPlanId={split() ? openPlanId() : null} onPlanMoved={moved} onOpenPlan={openPlan} />;
  const openPlans = computed(() => {
    const id = openPlanId();
    return id ? [{ id, generation: planGeneration() }] : [];
  });
  const plan = (projectRef: ProjectRef, withBack: boolean) => <ContextPanelHeaderSlotProvider value={null}>
    <Each of={openPlans()} key={({ id, generation }) => `${generation}:${id}`}>{(open) => {
      const { id } = untracked(open);
      return <SavedPlanView visible={props.visible ?? true} leading={withBack ? <KnowledgeBackButton label={t("rightSidebar.contextNotesTodo.plans.actions.back")} onClick={back} /> : null}
        savedProjectPlan={{ projectRef, planId: id }} {...planSendHost(projectRef, id)} onNavigatedToChat={back} onClose={back} />;
    }}</Each>
  </ContextPanelHeaderSlotProvider>;
  const content = (projectRef: ProjectRef) => {
    switch (activeTab()) {
      case "notes":
        return <NotesSection {...props.noteActions} splitTitle={splitNoteTitle} testID={part("notes")} projectRef={projectRef} notes={entry().notes} disabled={disabled()} query={query()} pinnedNoteIds={props.pinnedNoteIds ?? NO_PINS}
          onTogglePinned={(id: string, pinned: boolean) => pin("note", id, pinned)} openNoteId={openIdIn("notes")} onOpenNote={(id: string | null) => open("notes", id)} split={split()} />;
      case "todos":
        return <View class={wide() ? "mx-auto w-full max-w-[48rem]" : ""}>
          <TodosSection testID={part("todos")} projectPath={projectRef.path} todos={sortedTodos()} plans={entry().plans} onOpenPlan={fromTodo} query={query()} disabled={disabled()}
            canCreateWorktree={props.canCreateWorktree ?? false} sendingTodoId={props.send?.sendingTodoId ?? null} onPersistTodos={persist}
            onSendToCurrentSession={(todoText: string) => props.send?.sendToCurrentSession(todoText)} onSendToNewSession={(todoId: string, todoText: string) => props.send?.sendToNewSession(todoId, todoText)} onSendToNewWorktreeSession={(todoId: string, todoText: string) => props.send?.sendToNewWorktreeSession(todoId, todoText)} />
        </View>;
      case "memory":
        return <MemorySection {...props.memoryActions} testID={part("memory")} projectPath={projectRef.path} query={query()} openMemoryId={openIdIn("memory")} onOpenMemory={(id: string | null) => open("memory", id)} split={split()} />;
      case "plans":
        if (split()) return <KnowledgeSplit list={plansList(projectRef)} detail={openPlanId() ? plan(projectRef, false) : null} emptyLabel={t("rightSidebar.contextNotesTodo.plans.selectHint")} />;
        return entryOpen() ? plan(projectRef, true) : plansList(projectRef);
    }
  };
  const runtimeKey = signal(getRuntimeKey());
  cleanup(subscribeRuntimeEndpointChanged(() => runtimeKey.set(getRuntimeKey())));
  const shownProjects = computed(() => {
    const runtime = runtimeKey();
    return props.projectRef ? [{ project: props.projectRef, key: JSON.stringify([runtime, props.projectRef.path]) }] : [];
  });
  const hasProject = computed(() => shownProjects().length > 0);
  const body = () => (
    <Each of={shownProjects()} key={({ key }) => key}>{(shown) => (
      <View class={split() || entryOpen() ? "h-full min-h-0 min-w-0" : "min-w-0"}>{content(untracked(shown).project)}</View>
    )}</Each>
  );

  return () => hasProject() ? (
    <View testID={props.testID} class={`h-full min-h-0 w-full min-w-0 flex-col ${props.class ?? ""}`} onLayout={({ bounds }) => width.set(bounds.size.width)}>
      {props.inPanelHeader ? <ContextPanelHeaderToolbar>{toolbar()}</ContextPanelHeaderToolbar> : <View class="shrink-0 flex-row px-3 pt-2">{toolbar()}</View>}
      <KnowledgeEntryRefs.Provider value={registerEntry}>
      <View class="relative min-h-0 min-w-0 flex-1">
        {searchOpen() && (split() || !entryOpen()) ? <View class={`absolute top-2 z-20 ${split() ? "start-3" : "end-3"}`}>
          <KnowledgeSearchBar testID={part("search-field")} query={query()} onQueryChange={(value: string) => query.set(value)} placeholder={searchLabel()}
            nothingFound={query().trim().length > 0 && visibleTabs().every((id) => count(id) === 0)} focusRequest={searchFocus()} onClose={closeSearch} />
        </View> : null}
          {split() || entryOpen() ? (
            <View class={`h-full min-h-0 min-w-0 overflow-hidden ${split() ? "pe-[6px]" : "p-3 pe-[calc(0.75rem+6px)]"}`}>
              {body()}
            </View>
          ) : (
            <ScrollableOverlay ref={(ref) => { scrollRef = ref; }} onScroll={({ offset }) => { scrollTop = offset.y; }}
              outerClass="h-full min-w-0" class="p-3" disableHorizontal>
              {body()}
            </ScrollableOverlay>
          )}
      </View>
      </KnowledgeEntryRefs.Provider>
      <TodoSendDialog open={props.send?.pendingSendTarget != null} onOpenChange={(open: boolean) => { if (!open) props.send?.closeDialog(); }}
        target={props.send?.pendingSendTarget?.kind ?? "session"} projectDirectory={props.executionDirectory ?? projectPath()}
        submitting={props.send?.isSubmitting ?? false} onConfirm={(execution: TodoSendExecution) => props.send?.confirmSend(execution)} />
    </View>
  ) : (
    <View testID={props.testID} class={`w-full min-w-0 p-3 ${props.class ?? ""}`}><Text class={`${META} text-muted-foreground`}>{t("rightSidebar.contextNotesTodo.empty.selectProject")}</Text></View>
  );
}
