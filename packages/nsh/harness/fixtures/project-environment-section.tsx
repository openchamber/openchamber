import { View } from "nsh";

import type { EnvironmentUpdate, ProjectEnvironment } from "@/lib/environmentApi";

import { ProjectEnvironmentSection, type ProjectEnvironmentApi } from "../../src/ui/project-environment-section";
import {
  RELOADED_ENVIRONMENT,
  projectEnvironmentSectionStates,
  type ProjectEnvironmentSectionState,
} from "../../src/ui/project-environment-section.states";
import { probe } from "../probe";

const describe = (patch: EnvironmentUpdate) => JSON.stringify(patch);

function apiFor(state: ProjectEnvironmentSectionState): ProjectEnvironmentApi {
  let current: ProjectEnvironment | null = state.environment === "pending" || state.environment === "fail" ? null : state.environment;
  return {
    fetchProjectEnvironment: (projectId) => {
      probe(`${state.id}:fetch:${projectId}`)();
      if (state.environment === "pending") return new Promise<ProjectEnvironment>(() => {});
      if (state.environment === "fail" || !current) return Promise.reject(new Error("unreadable"));
      return Promise.resolve(current);
    },
    updateProjectEnvironment: async (projectId, patch) => {
      probe(`${state.id}:update:${describe(patch)}`)();
      if (!current) throw new Error("unreadable");
      const next = { ...current };
      if (patch.command !== undefined) next.command = patch.command;
      if (patch.agents !== undefined) next.agents = patch.agents;
      current = next;
      return next;
    },
    reloadProjectEnvironment: async (projectId) => {
      probe(`${state.id}:reload:${projectId}`)();
      current = { ...RELOADED_ENVIRONMENT, command: current?.command ?? RELOADED_ENVIRONMENT.command };
      return current;
    },
  };
}

export function ProjectEnvironmentSectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {projectEnvironmentSectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProjectEnvironmentSection testID={state.id} projectRef={{ id: state.projectId, path: `/home/dev/${state.projectId}` }} environmentApi={apiFor(state)} />
        </View>
      ))}
    </View>
  );
}
