import { View } from "nsh";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";

import { ProjectWorktreesTab } from "../../src/ui/project-worktrees-tab";
import { projectWorktreesTabStates } from "../../src/ui/project-worktrees-tab.states";
import type { ProjectWorktreesTabState } from "../../src/ui/project-worktrees-tab.states";
import { probe } from "../probe";

const saved = (name: string) => () => {
  probe(name)();
  return Promise.resolve(true);
};

const setupStateOf = (state: ProjectWorktreesTabState): ProjectSetupState => ({
  load: state.load,
  reload: () => {
    probe(`${state.id}:reload`)();
    return Promise.resolve();
  },
  write: {
    personalActions: saved(`${state.id}:personalActions`),
    sharedActions: saved(`${state.id}:sharedActions`),
    hiddenSharedActionIds: saved(`${state.id}:hiddenSharedActionIds`),
    personalCommands: saved(`${state.id}:personalCommands`),
    sharedCommands: saved(`${state.id}:sharedCommands`),
    personalTeardownCommands: saved(`${state.id}:personalTeardownCommands`),
    sharedTeardownCommands: saved(`${state.id}:sharedTeardownCommands`),
  },
});

export function ProjectWorktreesTabFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectWorktreesTabStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProjectWorktreesTab
            testID={state.id}
            projectRef={{ id: "repo", path: "/repo" }}
            setupState={setupStateOf(state)}
            onOpenWorktrees={state.manage ? probe(`${state.id}:onOpenWorktrees`) : undefined}
            updateProjectSetup={saved(`${state.id}:updateProjectSetup`)}
            saveWorktreeSetupWaitEnabled={saved(`${state.id}:saveWorktreeSetupWaitEnabled`)}
          />
        </View>
      ))}
    </View>
  );
}
