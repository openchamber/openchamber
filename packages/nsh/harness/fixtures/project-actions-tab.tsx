import { View } from "nsh";

import { ProjectActionsTab } from "../../src/ui/project-actions-tab";
import { projectActionsTabStates } from "../../src/ui/project-actions-tab.states";
import { probe } from "../probe";

const writer = (id: string, name: string) => () => {
  probe(`${id}:${name}`)();
  return Promise.resolve(true);
};

export function ProjectActionsTabFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectActionsTabStates.map(({ id, width, direction, load }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ProjectActionsTab
            testID={id}
            setupState={{
              load,
              reload: () => Promise.resolve(probe(`${id}:reload`)()),
              write: {
                personalActions: writer(id, "personalActions"),
                sharedActions: writer(id, "sharedActions"),
                hiddenSharedActionIds: writer(id, "hiddenSharedActionIds"),
                personalCommands: writer(id, "personalCommands"),
                sharedCommands: writer(id, "sharedCommands"),
                personalTeardownCommands: writer(id, "personalTeardownCommands"),
                sharedTeardownCommands: writer(id, "sharedTeardownCommands"),
              },
            }}
          />
        </View>
      ))}
    </View>
  );
}
