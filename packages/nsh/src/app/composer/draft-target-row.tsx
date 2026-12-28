import { effect, signal, type Accessor } from "nsh";

import { normalizePath } from "@/components/chat/composer/attachments/filePaths";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { sessionEvents } from "@/lib/sessionEvents";
import type { Theme } from "@/types/theme";

import { t } from "../../lib/i18n";
import { useProjectsInSidebarOrder } from "../../ported/components/session/sidebar/list/useProjectsInSidebarOrder";
import { useHook } from "../../state/hooks/use-hook";
import type { ComposerApi } from "../../ui/composer/Composer";
import { DraftWorktreeDialog } from "../../ui/composer-draft-targets";
import { MobileDraftTargetSheets } from "../../ui/draft-target-selectors";
import { createAutoMachinePick } from "../draft/draft-machines";
import { getProjectDisplayLabel, selectDraftDirectory, selectDraftMachine, selectDraftProject } from "../draft/draft-target";
import { createDraftQuickWorktree } from "../draft/quick-worktree";
import type { createDraftTargetState } from "./draft-target-state";

type RootBranch = { path: string; branch: string } | null;
type DraftPicker = "machine" | "project" | "branch";
type DraftTargetRowInput = {
  draft: Accessor<boolean>;
  exiting: Accessor<boolean>;
  theme: Accessor<Theme>;
  shortcut: (action: string) => string;
  onDirectoryChange: (directory: string | null) => void;
  getComposerInput: () => ComposerApi | undefined;
  state: ReturnType<typeof createDraftTargetState>;
};

const NO_OPTIONS: readonly never[] = [];

export function createDraftTargetRow(input: DraftTargetRowInput) {
  const { target, current, refresh, machines } = input.state;
  const announce = (changed: boolean) => {
    if (changed) input.onDirectoryChange(current().selectedDirectory);
  };

  const rootBranch = signal<RootBranch>(null);
  const dirtyDirectory = signal<string | null>(null);
  effect(() => {
    const path = input.draft() ? target().selectedProjectPath : null;
    const git = getRegisteredRuntimeAPIs()?.git;
    rootBranch.set(null);
    if (!path || !git) return;
    let live = true;
    void git.getGitStatus(path)
      .then((status) => {
        const branch = status.current?.trim() ?? "";
        if (live && branch) rootBranch.set({ path, branch });
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  });
  effect(() => {
    const directory = input.draft() ? target().selectedDirectory : null;
    const git = getRegisteredRuntimeAPIs()?.git;
    dirtyDirectory.set(null);
    if (!directory || !git) return;
    let live = true;
    void git.getGitStatus(directory)
      .then((status) => {
        if (live && (status.files?.length ?? 0) > 0) dirtyDirectory.set(directory);
      })
      .catch(() => undefined);
    return () => {
      live = false;
    };
  });

  const orderedProjects = useHook(() => useProjectsInSidebarOrder(target().projects, input.draft()));
  const picker = signal<DraftPicker | null>(null);
  const newWorktreeProject = signal<{ id: string; path: string } | null>(null);
  const changeDraftDirectory = (directory: string) => announce(selectDraftDirectory(current(), directory, machines.worktreeOptions()));
  const pickAutoMachine = createAutoMachinePick(changeDraftDirectory);
  const unavailableMachine = () => (input.draft() && !input.exiting() ? target().unavailableMachine : null);
  const targets = () => {
    const shown = target();
    const root = rootBranch();
    const rootValue = root && root.path === shown.selectedProjectPath ? normalizePath(root.path) : null;
    const rootOption = root && rootValue ? { value: rootValue, label: root.branch } : null;
    const machineBranchOptions = machines.branchOptions();
    const machineWorktreeOptions = machines.worktreeOptions();
    const localItems = rootOption ? [rootOption, ...shown.branchItems.filter((item) => item.value !== rootOption.value)] : shown.branchItems;
    const branchItems = [...localItems, ...machineBranchOptions, ...machineWorktreeOptions];
    const { selectedProject } = shown;
    const inProject = selectedProject.kind !== "chat";
    const selected = shown.selectedDirectory ?? branchItems[0]?.value ?? null;
    const selectedItem = selected ? branchItems.find((item) => item.value === selected) : undefined;
    return {
      projects: orderedProjects(),
      selectedMachineId: shown.selectedMachineId,
      machineOptions: shown.machineOptions,
      machineState: machines.state(),
      onMachineChange: (machineId: string) => announce(selectDraftMachine(current(), machineId, t("layout.mainTab.chat"))),
      onAutoMachine: () => pickAutoMachine(normalizePath(current().selectedProject.path)),
      selectedProject,
      selectedDirectory: shown.selectedDirectory,
      selectedBranchLabel: selectedItem?.label ?? shown.selectedBranchLabel,
      selectedBranchIsKnown: !shown.selectedDirectory || Boolean(selectedItem),
      hasUncommittedChanges: dirtyDirectory() !== null && dirtyDirectory() === shown.selectedDirectory,
      projectRootBranchOption: rootOption,
      worktreeBranchOptions: shown.worktreeBranchOptions,
      spaceBranchOptions: NO_OPTIONS,
      machineBranchOptions,
      machineWorktreeOptions,
      onCreateMachineWorktree: inProject ? (root: string, kind: "quick" | "custom") => {
        const project = { id: selectedProject.id, path: root };
        if (kind === "custom") newWorktreeProject.set(project);
        else void createDraftQuickWorktree(project);
      } : undefined,
      onCreateCustomWorktree: inProject ? () => newWorktreeProject.set({ id: selectedProject.id, path: selectedProject.path }) : undefined,
      branchItems,
      showBranchSelector: shown.selectedMachineId !== null ? inProject : Boolean(rootOption) || shown.worktreeBranchOptions.length > 0,
      onProjectChange: (projectId: string) => announce(selectDraftProject(current(), projectId)),
      onDirectoryChange: changeDraftDirectory,
      onAddProject: () => sessionEvents.requestDirectoryDialog(),
      theme: input.theme(),
      projectDisplayLabel: getProjectDisplayLabel,
      onRefreshTarget: refresh,
      onCreateQuickWorktree: () => void createDraftQuickWorktree(),
      shortcuts: {
        projectPicker: input.shortcut("open_draft_project_picker"),
        worktreePicker: input.shortcut("open_draft_worktree_picker"),
        addProject: input.shortcut("add_project"),
        newLead: input.shortcut("new_lead"),
      },
      showSelectors: !input.exiting(),
      exiting: input.exiting(),
      presentationClassName: `transition-opacity duration-[120ms] ease-out motion-reduce:transition-none ${input.exiting() ? "pointer-events-none opacity-0" : ""}`,
      onOpenPicker: (next: DraftPicker) => {
        if (next === "branch") refresh();
        picker.set(next);
      },
      getComposerInput: input.getComposerInput,
    };
  };

  return { targets, picker, newWorktreeProject, unavailableMachine };
}

export function DraftTargetDialogs(props: { row: ReturnType<typeof createDraftTargetRow>; sheets: boolean }) {
  const { targets, picker, newWorktreeProject } = props.row;
  return (
    <>
      {() => props.sheets ? <MobileDraftTargetSheets {...targets()} openPicker={picker()} onOpenPickerChange={picker.set} /> : null}
      <If when={newWorktreeProject()}>{(project) => <DraftWorktreeDialog project={project()} close={() => newWorktreeProject.set(null)} />}</If>
    </>
  );
}
