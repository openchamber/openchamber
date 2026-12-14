import { signal, View } from "nsh";
import type { DraftTargetProps } from "@/components/chat/composer/ui/DraftTargetSelectors";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { resolveWorktreeSetupCommands } from "@/lib/sharedTrustConfirmation";
import { createWorktreeWithDefaults } from "@/lib/worktrees/worktreeCreate";
import { validateWorktreeCreate } from "@/lib/worktrees/worktreeManager";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitBranches, useGitBranchesFetchedAt, useGitLoadingBranches, useGitStore } from "@/stores/useGitStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { useHook } from "../state/hooks/use-hook";
import { DraftFolderTarget } from "./draft-folder-target";
import { DraftTargetSelectors } from "./draft-target-selectors";
import { MobileDraftTargetTriggers } from "./mobile-draft-target-triggers";
import { NewWorktreeDialog } from "./new-worktree-dialog";

export type ComposerDraftTargetsProps = Omit<DraftTargetProps, "selectedProject"> & {
  selectedProject: DraftTargetProps["selectedProject"] | null;
  isVSCode: boolean;
  isMobile: boolean;
  showSelectors: boolean;
  exiting: boolean;
  presentationClassName: string;
  onOpenPicker: (picker: "machine" | "project" | "branch") => void;
  folderTarget?: Parameters<typeof DraftFolderTarget>[0];
  desktopSupport?: Omit<Partial<Parameters<typeof DraftTargetSelectors>[0]>, keyof DraftTargetProps>;
  mobileSupport?: Omit<Partial<Parameters<typeof MobileDraftTargetTriggers>[0]>, keyof DraftTargetProps | "onOpenPicker">;
  testID?: string;
};

function DraftWorktreeDialog(props: { project: ProjectRef; close: () => void }) {
  const branches = useHook(() => useGitBranches(props.project.path));
  const fetchedAt = useHook(() => useGitBranchesFetchedAt(props.project.path));
  const loading = useHook(() => useGitLoadingBranches(props.project.path));
  const projectId = props.project.id;
  return <NewWorktreeDialog
    open
    project={props.project}
    branches={branches() ?? undefined}
    branchesFetchedAt={fetchedAt()}
    isLoadingBranches={loading()}
    onOpenChange={(open) => { if (!open) props.close(); }}
    host={{
      fetchBranches: (project, remote) => {
        const git = getRegisteredRuntimeAPIs()?.git;
        if (git) void useGitStore.getState().fetchBranches(project.path, git, { remote });
      },
      validate: validateWorktreeCreate,
      create: async (project, args) => createWorktreeWithDefaults(project, { ...args, setupCommands: await resolveWorktreeSetupCommands(project) }),
    }}
    onWorktreeCreated={(path) => {
      const sessions = useSessionUIStore.getState();
      const target = { directoryOverride: path, bootstrapPendingDirectory: path, preserveDirectoryOverride: true };
      if (sessions.newSessionDraft.open) {
        sessions.overrideNewSessionDraftTarget({ ...target, projectId, pendingWorktreeRequestId: null });
      } else {
        sessions.openNewSessionDraft({ ...target, selectedProjectId: projectId });
      }
      useDirectoryStore.getState().setDirectory(path, { showOverlay: false });
    }}
  />;
}

export function ComposerDraftTargets(props: ComposerDraftTargetsProps) {
  const worktreeProject = signal<ProjectRef | null>(null);
  return () => {
    const {
      selectedProject, isVSCode, isMobile, showSelectors, exiting, presentationClassName, onOpenPicker,
      folderTarget, desktopSupport, mobileSupport, testID, ...target
    } = props;
    return (
      <>
        {isVSCode ? <DraftFolderTarget {...(folderTarget ?? {})} /> : null}
        {!isMobile && (showSelectors || exiting) && selectedProject ? (
          <View testID={testID ? `${testID}-desktop` : undefined} class={presentationClassName}>
            <DraftTargetSelectors {...target} {...desktopSupport} selectedProject={selectedProject} testID={testID ? `${testID}-selectors` : undefined}
              onCreateCustomWorktree={target.onCreateCustomWorktree ?? (!isVSCode && selectedProject.kind !== "chat" ? () => {
                worktreeProject.set({ id: selectedProject.id, path: selectedProject.path });
              } : undefined)} />
          </View>
        ) : null}
        {isMobile && showSelectors && selectedProject ? (
          <MobileDraftTargetTriggers {...target} {...mobileSupport} selectedProject={selectedProject} onOpenPicker={onOpenPicker} testID={testID ? `${testID}-mobile` : undefined} />
        ) : null}
        <If when={worktreeProject()}>{(project) => <DraftWorktreeDialog project={project()} close={() => worktreeProject.set(null)} />}</If>
      </>
    );
  };
}
