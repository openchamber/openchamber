import { colorScheme, computed, effect, untracked, View } from "nsh";
import { useContext } from "react";

import { useDraftHeading } from "@/components/chat/useDraftHeading";
import { ThemeSystemContext } from "@/contexts/theme-system-context";
import { getDefaultTheme } from "@/lib/theme/themes";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";

import { t } from "../../lib/i18n";
import { select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { DraftTargetSelectors } from "../../ui/draft-target-selectors";
import { DraftWelcome } from "../../ui/draft-welcome";
import { selectShownDraft } from "./draft-exit";
import {
  deriveDraftTarget,
  getProjectDisplayLabel,
  draftHoldsTarget,
  seedDraftDirectory,
  selectDraftDirectory,
  selectDraftProject,
  type DraftTarget,
} from "./draft-target";

export type DraftStartRequest = { text: string; type: "command" | "skill"; directory: string | null };

export type DraftScreenProps = {
  directory: string;
  onStartSession: (request: DraftStartRequest) => void;
  onDirectoryChange?: (directory: string | null) => void;
  exiting?: boolean;
  testID?: string;
};

const NO_OPTIONS: readonly never[] = [];

export function DraftScreen(props: DraftScreenProps) {
  const part = (name: string) => (props.testID ? `${props.testID}-${name}` : undefined);
  const projects = select(useProjectsStore, (state) => state.projects);
  const activeProjectId = select(useProjectsStore, (state) => state.activeProjectId);
  const draft = selectShownDraft();
  const worktrees = select(useSessionUIStore, (state) => state.availableWorktreesByProject);
  const isMobile = select(useUIStore, (state) => state.isMobile);
  const themeSystem = useHook(() => useContext(ThemeSystemContext));
  const theme = () => themeSystem()?.currentTheme ?? getDefaultTheme(colorScheme() === "dark");

  const target = computed<DraftTarget>(() => deriveDraftTarget({
    projects: projects(),
    activeProjectId: activeProjectId(),
    draft: draft(),
    worktreesByProject: worktrees(),
    chatLabel: t("layout.mainTab.chat"),
  }));

  const heading = useHook(() => useDraftHeading(target().projectLabel));

  const current = (): DraftTarget => {
    const ui = snapshot(useSessionUIStore);
    const configured = snapshot(useProjectsStore);
    return deriveDraftTarget({
      projects: configured.projects,
      activeProjectId: configured.activeProjectId,
      draft: ui.newSessionDraft,
      worktreesByProject: ui.availableWorktreesByProject,
      chatLabel: t("layout.mainTab.chat"),
    });
  };

  // Only a changed directory seeds the target: the phone shell derives it from the draft's own
  // override with the project as fallback, so seeding on every re-run would undo Chat.
  let seeded: string | null = null;
  effect(() => {
    const directory = props.directory;
    if (directory === seeded || props.exiting) return;
    const before = seeded;
    seeded = directory;
    untracked(() => {
      if (draftHoldsTarget(useSessionUIStore.getState().newSessionDraft, before)) return;
      seedDraftDirectory(current(), directory);
    });
  });

  const announce = (changed: boolean) => {
    if (changed) props.onDirectoryChange?.(current().selectedDirectory);
  };

  return (
    <View testID={props.testID} class="min-h-0 flex-1 flex-col">
      <DraftWelcome
        testID={part("welcome")}
        exiting={props.exiting}
        projectLabel={target().projectLabel}
        draftHeading={heading()}
        requestPresetSubmit={(text, type) => props.onStartSession({ text, type, directory: current().selectedDirectory })}
      />
      {isMobile() ? null : (
        <View class="items-center px-6 pb-4">
          <DraftTargetSelectors
            testID={part("target")}
            projects={target().projects}
            selectedProject={target().selectedProject}
            selectedDirectory={target().selectedDirectory}
            selectedBranchLabel={target().selectedBranchLabel}
            selectedBranchIsKnown={target().selectedBranchIsKnown}
            hasUncommittedChanges={false}
            projectRootBranchOption={null}
            worktreeBranchOptions={target().worktreeBranchOptions}
            spaceBranchOptions={NO_OPTIONS}
            machineBranchOptions={NO_OPTIONS}
            branchItems={target().branchItems}
            showBranchSelector={false}
            onProjectChange={(projectId) => announce(selectDraftProject(current(), projectId))}
            onDirectoryChange={(directory) => announce(selectDraftDirectory(current(), directory))}
            theme={theme()}
            projectDisplayLabel={getProjectDisplayLabel}
          />
        </View>
      )}
    </View>
  );
}
