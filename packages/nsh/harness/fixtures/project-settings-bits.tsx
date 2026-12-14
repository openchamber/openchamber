import { View } from "nsh";
import type { ProjectSetupState } from "@/components/sections/projects/useProjectSetup";

import { ProjectScopeChip, ProjectSetupUnavailable } from "../../src/ui/project-settings-bits";
import { projectSettingsBitsProjectSetupUnavailableStates, projectSettingsBitsStates } from "../../src/ui/project-settings-bits.states";
import { probe } from "../probe";

const written = () => Promise.resolve(true);

const setupState = (id: string, load: "loading" | "failed"): ProjectSetupState => ({
  load: { state: load },
  reload: () => {
    probe(`${id}:reload`)();
    return Promise.resolve();
  },
  write: {
    personalActions: written,
    sharedActions: written,
    hiddenSharedActionIds: written,
    personalCommands: written,
    sharedCommands: written,
    personalTeardownCommands: written,
    sharedTeardownCommands: written,
  },
});

export function ProjectScopeChipFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectSettingsBitsStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="items-start" style={{ width, direction }}>
          <ProjectScopeChip testID={id} {...props} />
        </View>
      ))}
      {projectSettingsBitsProjectSetupUnavailableStates.map(({ id, width, direction, load }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ProjectSetupUnavailable testID={id} setupState={setupState(id, load)} />
        </View>
      ))}
    </View>
  );
}
