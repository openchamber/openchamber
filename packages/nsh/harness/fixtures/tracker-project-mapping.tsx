import { host, View } from "nsh";

import type { TrackerAPI, TrackerMappingResult } from "@/lib/trackers/types";

import { TrackerProjectMapping } from "../../src/ui/tracker-project-mapping";
import { trackerMappingProjects, trackerProjectMappingStates } from "../../src/ui/tracker-project-mapping.states";
import type { TrackerProjectMappingState } from "../../src/ui/tracker-project-mapping.states";
import { probe } from "../probe";

function fixtureTrackers(state: TrackerProjectMappingState): Pick<TrackerAPI, "mappingGet" | "mappingSet"> {
  let current = state.result;
  const failSave = host.params.save === "fail";
  return {
    mappingGet: async () => {
      probe(`${state.id}:get:${state.providerId}`)();
      if (current === "fail") throw new Error("offline");
      return current;
    },
    mappingSet: async (_provider, mapping) => {
      probe(`${state.id}:set:${mapping.defaultProjectPath ?? "none"}:${Object.entries(mapping.containerProjectPaths).map(([id, path]) => `${id}=${path}`).join(",")}`)();
      if (failSave) throw new Error("offline");
      if (current === "fail" || !current.connected) return { connected: false };
      const next: TrackerMappingResult = {
        connected: true,
        defaultProjectPath: mapping.defaultProjectPath,
        containers: current.containers.map((entry) => ({ ...entry, projectPath: mapping.containerProjectPaths[entry.id] ?? null })),
      };
      current = next;
      return next;
    },
  };
}

export function TrackerProjectMappingFixture() {
  const projects = host.params.projects === "none" ? [] : trackerMappingProjects;
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {trackerProjectMappingStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <TrackerProjectMapping
            testID={state.id}
            trackers={fixtureTrackers(state)}
            providerId={state.providerId}
            provider={state.provider}
            accountId="account-1"
            projects={projects}
            onSaveStateChange={(saveState) => probe(`${state.id}:save-state:${saveState}`)()}
          />
        </View>
      ))}
    </View>
  );
}
