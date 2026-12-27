import { host, mount, View } from "nsh";

import { getDefaultTheme } from "@/lib/theme/themes";

import { DraftTargetSelectors } from "../../src/ui/draft-target-selectors";
import { draftTargetProjects } from "../../src/ui/draft-target-selectors.states";

const flag = (name: string) => host.params[name] === "true";
const branch = { value: flag("space") ? "/spaces/a1b2c3d4e5f6/app" : "/Users/dev/app", label: "feature/keep-labels-readable" };
const project = { ...draftTargetProjects[0], iconImage: flag("picture") ? { mime: "image/png", updatedAt: 1, source: "custom" as const } : undefined };
const machine = { id: "build", label: "Build server", unavailable: flag("warnings") ? true as const : undefined };

mount(() => (
  <View class="w-full bg-background">
    <DraftTargetSelectors
      testID="row"
      projects={draftTargetProjects}
      selectedMachineId={machine.id}
      machineOptions={[machine]}
      onMachineChange={() => undefined}
      machineState={{
        selectedMachineValue: machine.id,
        selectedMachineOption: machine,
        selectedMachineLabel: machine.label,
        selectedRemoteTarget: null,
        selectedRemoteRoot: null,
        selectedRemoteWorktrees: [],
      }}
      selectedProject={flag("chat") ? draftTargetProjects[2] : project}
      selectedDirectory={branch.value}
      selectedBranchLabel={branch.label}
      selectedBranchIsKnown
      hasUncommittedChanges={flag("warnings")}
      projectRootBranchOption={branch}
      worktreeBranchOptions={[]}
      spaceBranchOptions={[]}
      machineBranchOptions={[]}
      branchItems={[branch]}
      showBranchSelector
      onProjectChange={() => undefined}
      onDirectoryChange={() => undefined}
      theme={getDefaultTheme(false)}
    />
  </View>
));
