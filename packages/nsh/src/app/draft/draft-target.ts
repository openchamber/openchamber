import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import type { DraftTargetProject } from "@/components/chat/composer/state/useDraftTarget";
import {
  draftMachineOptions, keptMachineProject, listedDraftProjectId, LOCAL_MACHINE_ID, machineDraftProjects, machineTargetOptions,
  projectsForMachine, unavailableMachineOf, type DraftMachineOption, type MachineTargetOption, type MachineWorktreeOption,
} from "@/components/chat/composer/state/machineTargetOptions";
import { openMachineWorkDialog } from "@/components/machine-work/machineWorkDialogState";
import { CHAT_DRAFT_PROJECT_ID } from "@/lib/chatDirectoryRoots";
import { formatDirectoryName } from "@/lib/directoryDisplay";
import { nodeIdOfLocation } from "@/lib/locations/location";
import { noteMachineWorktrees, useNodesStore, type NodeMark } from "@/lib/locations/nodes-store";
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
  machines: ReadonlyMap<string, NodeMark>;
  machinesLoaded: boolean;
  chatLabel: string;
  thisComputerLabel: string;
  unnamedMachineLabel: string;
};

export type DraftTarget = {
  projects: readonly DraftTargetProject[];
  selectedMachineId: string | null;
  machineOptions: readonly DraftMachineOption[];
  machineRootOptions: readonly MachineTargetOption[];
  selectedMachineRoot: string | null;
  unavailableMachine: string | null;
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
    : draft.selectedProjectId ? projects.find((project) => project.id === draft.selectedProjectId)
      ?? machineDraftProjects(input.machines, input.projects).get(draft.selectedProjectId)
      ?? keptMachineProject(draft.selectedProjectId, draft.directoryOverride ?? null) : null;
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
  const selectedMachineId = nodeIdOfLocation(selectedDirectory);
  const machineRootOptions = machineRootsOf(input, selectedProjectPath, selectedDirectory, selectedMachineId);
  const selectedMachineRoot = selectedMachineId === null
    ? null
    : (machineRootOptions.find((option) => option.value === selectedDirectory)
      ?? machineRootOptions.find((option) => nodeIdOfLocation(option.value) === selectedMachineId))?.value ?? null;
  const unavailableMachine = unavailableMachineOf(input.machines, input.machinesLoaded, selectedDirectory, input.unnamedMachineLabel);
  const branchItems = worktreeBranchOptions;
  const selectedValue = selectedDirectory ?? branchItems[0]?.value ?? null;
  const selectedBranchLabel = selectedValue
    ? branchItems.find((item) => item.value === selectedValue)?.label ?? unavailableMachine ?? formatDirectoryName(selectedValue)
    : null;
  const selectedBranchIsKnown = !selectedDirectory || worktreeBranchOptions.some((option) => option.value === selectedDirectory);

  return {
    projects: projectsForMachine(input.machines, selectedMachineId, input.projects, chatProject),
    selectedMachineId,
    machineOptions: draftMachineOptions(input.machines, selectedMachineId, input.thisComputerLabel, input.unnamedMachineLabel),
    machineRootOptions,
    selectedMachineRoot,
    unavailableMachine,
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

function machineRootsOf(
  { machines, unnamedMachineLabel }: DraftTargetInput,
  projectPath: string | null,
  selectedDirectory: string | null,
  machineId: string | null,
): MachineTargetOption[] {
  const roots = machineTargetOptions(machines, projectPath, selectedDirectory, unnamedMachineLabel);
  if (!machineId || !projectPath || nodeIdOfLocation(projectPath) !== machineId || roots.some((option) => option.value === projectPath)) return roots;
  const machine = machines.get(machineId);
  const label = machine?.name || unnamedMachineLabel;
  return [...roots, machine?.reach === "online" ? { value: projectPath, label } : { value: projectPath, label, unavailable: true }];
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
  if (target.selectedMachineId === null && projects.activeProjectId !== projectId) projects.setActiveProjectIdOnly(projectId);
  store.setNewSessionDraftTarget({ projectId, directoryOverride: project.path }, { force: true });
  return true;
}

export function selectDraftMachine(target: DraftTarget, machineId: string, chatLabel: string): boolean {
  if (draftIsBusy() || (target.selectedMachineId ?? LOCAL_MACHINE_ID) === machineId) return false;
  const { projects: configured, activeProjectId, setActiveProjectIdOnly } = useProjectsStore.getState();
  const store = useSessionUIStore.getState();
  const chatProject = chatProjectOf(chatLabel);
  const { selectedProject } = target;
  const listedId = listedDraftProjectId(selectedProject, target.projects);
  if (machineId === LOCAL_MACHINE_ID) {
    const project = configured.find((entry) => entry.id === listedId) ?? configured.find((entry) => entry.id === activeProjectId) ?? configured[0];
    releaseDraftDirectoryPin();
    if (project && activeProjectId !== project.id) setActiveProjectIdOnly(project.id);
    store.setNewSessionDraftTarget(
      project ? { projectId: project.id, directoryOverride: project.path } : { projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null },
      { force: true },
    );
    return true;
  }
  const there = projectsForMachine(useNodesStore.getState().nodes, machineId, configured, chatProject);
  const project = there.find((entry) => entry.id === listedId) ?? there[0];
  if (project) {
    releaseDraftDirectoryPin();
    store.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: project.path }, { force: true });
    return true;
  }
  if (selectedProject.kind !== "chat") {
    openMachineWorkDialog({
      kind: "use-project",
      directory: selectedProject.path,
      label: target.projectLabel ?? selectedProject.path,
      machineId,
      next: { kind: "draft", projectId: selectedProject.id, draftId: store.newSessionDraft.draftId },
    });
  }
  return false;
}

export function selectDraftDirectory(target: DraftTarget, directory: string, machineWorktrees: readonly MachineWorktreeOption[] = []): boolean {
  if (draftIsBusy()) return false;
  if (useSessionUIStore.getState().newSessionDraft.preserveDirectoryOverride && normalizePath(directory) === target.selectedDirectory) return false;
  releaseDraftDirectoryPin();
  const machineWorktree = machineWorktrees.find((option) => option.value === normalizePath(directory));
  if (machineWorktree) noteMachineWorktrees(machineWorktree.root, [machineWorktree.value], "chosen");
  useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: target.selectedProject.id, directoryOverride: directory }, { force: true });
  return true;
}
