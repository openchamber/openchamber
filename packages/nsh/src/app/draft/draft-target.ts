import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectoryRoots";
import { formatDirectoryName } from "@/lib/directoryDisplay";
import type { NewSessionDraftState } from "@/sync/session-ui-store";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { buildSessionTargetOptions } from "@/sync/session-worktree-contract";
import { useProjectsStore } from "@/stores/useProjectsStore";
import type { WorktreeMetadata } from "@/types/worktree";

export type BranchOption = { value: string; label: string; pending?: boolean };

export type DraftTargetInput = {
  projects: readonly DraftTargetProject[];
  activeProjectId: string | null;
  draft: NewSessionDraftState;
  worktreesByProject: ReadonlyMap<string, readonly WorktreeMetadata[]>;
  chatLabel: string;
};

export type DraftTarget = {
  projects: readonly DraftTargetProject[];
  selectedProject: DraftTargetProject;
  selectedProjectPath: string | null;
  projectLabel: string | null;
  selectedDirectory: string | null;
  worktreeBranchOptions: readonly BranchOption[];
  branchItems: readonly BranchOption[];
  selectedBranchLabel: string | null;
  selectedBranchIsKnown: boolean;
};

export const getProjectDisplayLabel = (project: { label?: string; path: string }): string =>
  project.label?.trim() || formatDirectoryName(project.path);

export const chatProjectOf = (label: string): DraftTargetProject => ({ id: CHAT_DRAFT_PROJECT_ID, path: "", label, kind: "chat" });

export function deriveDraftTarget(input: DraftTargetInput): DraftTarget {
  const chatProject = chatProjectOf(input.chatLabel);
  const projects = [chatProject, ...input.projects];
  const { draft } = input;
  const explicit = draft.target === "chat"
    ? chatProject
    : draft.selectedProjectId ? projects.find((project) => project.id === draft.selectedProjectId) ?? null : null;
  const active = input.activeProjectId ? projects.find((project) => project.id === input.activeProjectId) ?? null : null;
  const selectedProject = explicit ?? active ?? input.projects[0] ?? chatProject;
  const selectedProjectPath = selectedProject.kind === "chat" ? null : normalizePath(selectedProject.path);
  const projectLabel = selectedProject.kind === "chat" ? null : getProjectDisplayLabel(selectedProject);

  const worktrees = selectedProjectPath
    ? input.worktreesByProject.get(selectedProjectPath) ?? input.worktreesByProject.get(selectedProject.path) ?? []
    : [];
  const worktreeBranchOptions = buildSessionTargetOptions({
    projectRoot: normalizePath(selectedProject.path) ?? "",
    rootBranch: "",
    worktrees: [...worktrees],
    pendingBootstrapDirectory: draft.bootstrapPendingDirectory ?? null,
  })
    .filter((option) => option.kind === "worktree")
    .map(({ value, label, pending }) => (pending ? { value, label, pending } : { value, label }));

  const selectedDirectory = normalizePath(draft.bootstrapPendingDirectory ?? null)
    ?? normalizePath(draft.directoryOverride ?? null)
    ?? selectedProjectPath;
  const branchItems = worktreeBranchOptions;
  const selectedValue = selectedDirectory ?? branchItems[0]?.value ?? null;
  const selectedBranchLabel = selectedValue
    ? branchItems.find((item) => item.value === selectedValue)?.label ?? formatDirectoryName(selectedValue)
    : null;
  const selectedBranchIsKnown = !selectedDirectory || worktreeBranchOptions.some((option) => option.value === selectedDirectory);

  return {
    projects,
    selectedProject,
    selectedProjectPath,
    projectLabel,
    selectedDirectory,
    worktreeBranchOptions,
    branchItems,
    selectedBranchLabel,
    selectedBranchIsKnown,
  };
}

const draftIsBusy = () => {
  const draft = useSessionUIStore.getState().newSessionDraft;
  return Boolean(draft.pendingWorktreeRequestId || draft.bootstrapPendingDirectory);
};

const releaseDraftDirectoryPin = () => {
  const store = useSessionUIStore.getState();
  if (store.newSessionDraft.preserveDirectoryOverride) store.setDraftPreserveDirectoryOverride(false);
};

export function selectDraftProject(target: DraftTarget, projectId: string): boolean {
  if (draftIsBusy()) return false;
  const project = target.projects.find((entry) => entry.id === projectId);
  if (!project) return false;
  if (useSessionUIStore.getState().newSessionDraft.preserveDirectoryOverride && projectId === target.selectedProject.id) return false;
  releaseDraftDirectoryPin();
  const store = useSessionUIStore.getState();
  if (project.kind === "chat") {
    store.setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null }, { force: true });
    return true;
  }
  const projects = useProjectsStore.getState();
  if (projects.activeProjectId !== projectId) projects.setActiveProjectIdOnly(projectId);
  store.setNewSessionDraftTarget({ projectId, directoryOverride: project.path }, { force: true });
  return true;
}

export function selectDraftDirectory(target: DraftTarget, directory: string): boolean {
  if (draftIsBusy()) return false;
  if (useSessionUIStore.getState().newSessionDraft.preserveDirectoryOverride && normalizePath(directory) === target.selectedDirectory) return false;
  releaseDraftDirectoryPin();
  useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: target.selectedProject.id, directoryOverride: directory }, { force: true });
  return true;
}

let keptTarget: number | null = null;
export const keepDraftTarget = (draftId: number) => { keptTarget = draftId; };

/** The draft opened with an explicit folder (a project picked from the sidebar): the owner's
 *  directory must not replace it. A plain new draft, Chat by default, takes the owner's as before. */
export const draftHoldsTarget = (
  draft: { draftId: number; directoryOverride?: string | null; target?: "chat" | "project" },
  ownerBefore: string | null,
): boolean => ownerBefore === null ? Boolean(draft.directoryOverride) || draft.draftId === keptTarget : ownerBefore !== "" && draft.target === "chat";

export function seedDraftDirectory(target: DraftTarget, directory: string): void {
  const wanted = normalizePath(directory);
  if (!wanted || wanted === target.selectedDirectory) return;
  const project = target.projects.find((entry) => entry.kind !== "chat" && normalizePath(entry.path) === wanted);
  useSessionUIStore.getState().setNewSessionDraftTarget(
    project ? { projectId: project.id, directoryOverride: wanted } : { directoryOverride: wanted },
    { force: true },
  );
}
