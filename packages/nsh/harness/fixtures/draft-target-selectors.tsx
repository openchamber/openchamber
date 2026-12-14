import { View } from "nsh";

import { getDefaultTheme } from "@/lib/theme/themes";

import { DraftTargetSelectors } from "../../src/ui/draft-target-selectors";
import { draftTargetProjects, draftTargetSelectorsStates } from "../../src/ui/draft-target-selectors.states";
import { probe } from "../probe";

export function DraftTargetSelectorsFixture() {
  const theme = getDefaultTheme(false);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {draftTargetSelectorsStates.map((state) => {
        const selected = draftTargetProjects.find((project) => project.id === state.selectedProjectId) ?? draftTargetProjects[0];
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            {selected ? (
              <DraftTargetSelectors
                testID={state.id}
                projects={draftTargetProjects}
                selectedProject={selected}
                selectedDirectory={null}
                selectedBranchLabel={null}
                selectedBranchIsKnown={false}
                hasUncommittedChanges={false}
                projectRootBranchOption={null}
                worktreeBranchOptions={[]}
                spaceBranchOptions={[]}
                machineBranchOptions={[]}
                branchItems={[]}
                showBranchSelector={false}
                onProjectChange={(projectId) => probe(`project:${state.id}:${projectId}`)()}
                onDirectoryChange={(directory) => probe(`directory:${state.id}:${directory}`)()}
                onAddProject={probe(`add-project:${state.id}`)}
                theme={theme}
              />
            ) : null}
          </View>
        );
      })}
    </View>
  );
}
