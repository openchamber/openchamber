import { View } from "nsh";

import { startMemoryTidy, startMemoryToDocs } from "@/components/session/project-context/memoryTidy";
import { useSessionKnowledgePins } from "@/components/session/project-context/useSessionKnowledgePins";

import { resolveProjectContextId } from "@/lib/projectContextApi";
import type { ProjectRef } from "@/lib/projectContextApi";
import { observeProjectContext } from "@/lib/projectContextSync";
import { createProjectIdFromPath } from "@/lib/projectId";
import { openSessionLink } from "@/lib/router/openSessionFromRoute";
import type { ViewedNodePlan } from "@/lib/viewedNodePlan";
import { selectProjectMemoryForPath, useAgentMemoryStore } from "@/stores/useAgentMemoryStore";
import { EMPTY_PROJECT_CONTEXT_ENTRY, useProjectContextStore } from "@/stores/useProjectContextStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { t } from "../lib/i18n";
import { memo, select, track } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { NodePlanView } from "./node-plan-view";
import { useInContextPanelHeader } from "./context-panel-header-slot";
import { pendingKnowledgeDeletes, scheduleKnowledgeDelete } from "./pending-knowledge-deletes";
import { ToasterScope } from "./toaster-scope";
import { ProjectNotesTodoPanel } from "./project-notes-todo-panel";

type ProjectPlan = { id: string; title: string; projectRef: ProjectRef };

export type ProjectContextPanelProps = {
  visible?: boolean;
  onActionComplete?: () => void;
  onOpenPlan?: (plan: ProjectPlan) => void;
  projectRef?: ProjectRef | null;
  projectLabel?: string | null;
  executionDirectory?: string;
  canCreateWorktree?: boolean;
  plan?: ViewedNodePlan | null;
  testID?: string;
};

const CHAT_PROJECT = "openchamber:chats";

export function ProjectContextPanel(props: ProjectContextPanelProps) {
  const inPanelHeader = useInContextPanelHeader();
  const sessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const directory = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const projects = select(useProjectsStore, (state) => state.projects);
  const label = (project: ProjectRef | null) => {
    if (!project) return null;
    if (project.id === CHAT_PROJECT) return t("sessions.sidebar.activity.chatsTitle");
    return props.projectLabel ?? (projects().find(({ id }) => id === project.id)?.label?.trim() || project.path);
  };
  const plan = () => {
    const current = props.plan;
    return current && sessionId() === current.sessionId && directory() === current.directory ? current : null;
  };
  const store = () => useProjectContextStore.getState();
  const toasterId = ToasterScope();
  const scheduleDelete = (request: Parameters<typeof scheduleKnowledgeDelete>[0]) => scheduleKnowledgeDelete({ ...request, toasterId });
  const memoryStore = () => useAgentMemoryStore.getState();
  const memoryData = memo(() => {
    const state = track(useAgentMemoryStore);
    const path = props.projectRef?.path ?? null;
    return {
      global: state.global,
      project: selectProjectMemoryForPath(state, path),
      globalFailed: state.globalFailed,
      projectFailed: state.projectFailed,
      tidyReady: Boolean(path) && state.loaded && !state.loading && !state.globalFailed && !state.projectFailed
        && state.projectPath === path && state.global.length + state.project.length > 0,
      error: state.error,
      dream: state.dream,
    };
  });
  const contextEntry = memo(() => {
    const id = resolveProjectContextId(props.projectRef ?? null);
    return (id ? track(useProjectContextStore).entries[id] : undefined) ?? EMPTY_PROJECT_CONTEXT_ENTRY;
  });
  const globalMemory = select(useAgentMemoryStore, (state) => state.global);
  const projectMemory = memo(() => selectProjectMemoryForPath(track(useAgentMemoryStore), props.projectRef?.path ?? null));
  const memoryDisabled = select(useAgentMemoryStore, (state) => state.disabled);
  const pins = useHook(() => useSessionKnowledgePins(props.projectRef ?? null));
  const isPendingDelete = (section: "notes" | "plans" | "memory", id: string, scope?: "global" | "project") => {
    const project = props.projectRef;
    const key = section === "memory" ? `memory:${scope}:${id}` : project ? `${section === "notes" ? "note" : "plan"}:${createProjectIdFromPath(project.path)}:${id}` : "";
    return pendingKnowledgeDeletes().has(key);
  };
  const noteActions = {
    createNote: (project: ProjectRef, value: { body: string }) => store().createNote(project, value),
    saveNoteBody: (project: ProjectRef, noteId: string, body: string) => store().saveNoteBody(project, noteId, body),
    deleteNote: (project: ProjectRef, noteId: string) => store().deleteNote(project, noteId),
    getProjectError: (project: ProjectRef) => store().getEntry(project).error,
    get pendingDeletes() { return pendingKnowledgeDeletes(); },
    scheduleDelete,
    openSessionLink: (sessionId: string, messageId: string | null) => openSessionLink(sessionId, messageId),
  };
  const planActions = {
    createPlan: async (project: ProjectRef, draft: { title: string; body: string }) => {
      const plan = await store().createPlan(project, draft);
      return plan ? { ok: true as const, plan } : { ok: false as const, description: store().getEntry(project).error ?? undefined };
    },
    refreshPlans: (project: ProjectRef, options: { force: true }) => store().load(project, options),
  };
  const memoryActions = {
    get memory() { return memoryData(); },
    deleteEntry: (scope: "global" | "project", memoryId: string, projectPath: string | null) => memoryStore().deleteEntry(scope, memoryId, projectPath),
    saveEntry: (scope: "global" | "project", memoryId: string, patch: { title?: string; body?: string }) => memoryStore().saveEntry(scope, memoryId, patch),
    undoDream: (scope: "global" | "project", projectPath: string | null) => memoryStore().undoDream(scope, projectPath),
    isPendingDelete: (scope: "global" | "project", memoryId: string) => pendingKnowledgeDeletes().has(`memory:${scope}:${memoryId}`),
    scheduleDelete: (request: { scope: "global" | "project"; memoryId: string; message: string; undoLabel: string; run: () => Promise<boolean>; onFailure: () => void }) =>
      scheduleDelete({ key: `memory:${request.scope}:${request.memoryId}`, message: request.message, undoLabel: request.undoLabel, run: request.run, onFailure: request.onFailure }),
    startMemoryTidy,
    startMemoryToDocs,
  };
  const content = () => {
    const currentPlan = plan();
    if (currentPlan) return <NodePlanView plan={currentPlan} />;
    const project = props.projectRef ?? null;
    return (
      <View class="h-full min-h-0 overflow-hidden bg-background">
        <ProjectNotesTodoPanel
          projectRef={project}
          executionDirectory={props.executionDirectory ?? project?.path}
          visible={props.visible ?? true}
          projectLabel={label(project)}
          inPanelHeader={inPanelHeader}
          canCreateWorktree={Boolean(project && project.id !== CHAT_PROJECT && props.canCreateWorktree)}
          onActionComplete={props.onActionComplete}
          onOpenPlan={props.onOpenPlan}
          contextEntry={contextEntry()}
          observe={observeProjectContext}
          saveTodos={(project: ProjectRef, todos, change) => store().saveTodos(project, todos, change)}
          globalMemory={globalMemory()}
          projectMemory={projectMemory()}
          memoryDisabledByServer={memoryDisabled()}
          isPendingDelete={isPendingDelete}
          pinnedNoteIds={pins().pinnedNoteIds}
          pinnedPlanIds={pins().pinnedPlanIds}
          toggleSessionPin={pins().togglePin}
          noteActions={noteActions}
          planActions={planActions}
          memoryActions={memoryActions}
        />
      </View>
    );
  };
  return <View testID={props.testID} class="h-full min-h-0">{content()}</View>;
}
