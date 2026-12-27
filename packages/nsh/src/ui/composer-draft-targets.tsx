import { computed, signal, untracked, View } from "nsh";
import type { DraftTargetProps } from "@/components/chat/composer/ui/DraftTargetSelectors";
import type { ProjectRef } from "@/lib/worktrees/worktreeManager";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { WorktreeCreator } from "../app/projects/lazy-dialogs";
import { DraftFolderTarget } from "./draft-folder-target";
import { DraftTargetSelectors } from "./draft-target-selectors";
import { MobileDraftTargetTriggers } from "./mobile-draft-target-triggers";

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

export function DraftWorktreeDialog(props: { project: ProjectRef; close: () => void }) {
  const projectId = props.project.id;
  return <WorktreeCreator
    open
    project={props.project}
    onOpenChange={(open) => { if (!open) props.close(); }}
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
  let lastProject: NonNullable<ComposerDraftTargetsProps["selectedProject"]> | null = null;
  const selectedProject = computed(() => {
    lastProject = props.selectedProject ?? lastProject;
    return lastProject;
  });
  const onDesktop = computed(() => !props.isMobile && (props.showSelectors || props.exiting) && props.selectedProject !== null);
  const onPhone = computed(() => props.isMobile && props.showSelectors && props.selectedProject !== null);
  const createWorktree = () => {
    const project = props.selectedProject;
    if (props.onCreateCustomWorktree) return props.onCreateCustomWorktree;
    if (props.isVSCode || !project || project.kind === "chat") return undefined;
    return () => worktreeProject.set({ id: project.id, path: project.path });
  };
  return (
    <>
      {props.isVSCode ? <DraftFolderTarget {...(props.folderTarget ?? {})} /> : null}
      {() => {
        const project = untracked(selectedProject);
        return onDesktop() && project ? (
          <View testID={props.testID ? `${props.testID}-desktop` : undefined} class={props.presentationClassName}>
            <DraftTargetSelectors {...props} {...props.desktopSupport} selectedProject={selectedProject() ?? project}
              testID={props.testID ? `${props.testID}-selectors` : undefined} onCreateCustomWorktree={createWorktree()} />
          </View>
        ) : null;
      }}
      {() => {
        const project = untracked(selectedProject);
        return onPhone() && project ? (
          <MobileDraftTargetTriggers {...props} {...props.mobileSupport} selectedProject={selectedProject() ?? project}
            testID={props.testID ? `${props.testID}-mobile` : undefined} />
        ) : null;
      }}
      <If when={worktreeProject()}>{(project) => <DraftWorktreeDialog project={project()} close={() => worktreeProject.set(null)} />}</If>
    </>
  );
}
