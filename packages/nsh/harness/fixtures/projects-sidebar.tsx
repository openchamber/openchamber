import { View } from "nsh";

import { ProjectsSidebar } from "../../src/ui/projects-sidebar";
import { projectsSidebarProjects, projectsSidebarStates } from "../../src/ui/projects-sidebar.states";
import { probe } from "../probe";

export function ProjectsSidebarFixture() {
  return (
    <View testID="fixture" class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground antialiased">
      {projectsSidebarStates.map(({ id, width, height, direction }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <ProjectsSidebar
            testID={id}
            projects={projectsSidebarProjects}
            onItemSelect={probe(`select:${id}`)}
            onAddProject={probe(`add:${id}`)}
          />
        </View>
      ))}
    </View>
  );
}
