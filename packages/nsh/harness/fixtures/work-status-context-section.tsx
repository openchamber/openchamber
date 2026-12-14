import { View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { WorkStatusContextSection } from "../../src/ui/work-status-context-section";
import {
  WORK_STATUS_CONTEXT_DIRECTORY,
  WORK_STATUS_CONTEXT_TRACKER_NAMES,
  workStatusContextSectionStates,
} from "../../src/ui/work-status-context-section.states";
import { probe } from "../probe";

export function WorkStatusContextSectionFixture() {
  useUIStore.setState({ workStatusExpandedSections: { "context-sources": true } });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {workStatusContextSectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorkStatusContextSection
            testID={state.id}
            sessionId={state.sessionId}
            directory={WORK_STATUS_CONTEXT_DIRECTORY}
            linked={state.linked}
            trackerNames={WORK_STATUS_CONTEXT_TRACKER_NAMES}
            knowledge={state.knowledge}
            loadedSkills={state.loadedSkills}
            skillCount={0}
            mcpCount={0}
            onUnpinNote={probe(`${state.id}-unpin-note`)}
            onUnpinPlan={probe(`${state.id}-unpin-plan`)}
            onUnlink={probe(`${state.id}-unlink`)}
            onOpenLinked={probe(`${state.id}-open-linked`)}
            onCopyLink={probe(`${state.id}-copy`)}
            onOpenSkill={probe(`${state.id}-open-skill`)}
          />
        </View>
      ))}
    </View>
  );
}
