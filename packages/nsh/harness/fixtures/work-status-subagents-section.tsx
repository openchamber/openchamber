import { View } from "nsh";
import { useUIStore } from "@/stores/useUIStore";

import { WorkStatusSubagentsSection } from "../../src/ui/work-status-subagents-section";
import { SUBAGENTS_DIRECTORY, subagentRowsOf, workStatusSubagentsSectionStates } from "../../src/ui/work-status-subagents-section.states";
import { probe } from "../probe";

export function WorkStatusSubagentsSectionFixture() {
  useUIStore.setState({ workStatusExpandedSections: {}, isMobile: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusSubagentsSectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorkStatusSubagentsSection
            testID={state.id}
            sessionId={state.parentId}
            directory={SUBAGENTS_DIRECTORY}
            rows={subagentRowsOf(state)}
            openSubagentsPanel={(directory) => probe(`${state.id}:panel:${directory}`)()}
            openChildSession={(childId, label, childDirectory) => probe(`${state.id}:child:${childId}:${label}:${childDirectory ?? ""}`)()}
            onPresence={(section, present) => probe(`${state.id}:presence:${section}:${present}`)()}
          />
        </View>
      ))}
    </View>
  );
}
