import { host, View } from "nsh";
import type { SubagentRow } from "@/components/chat/work-status/useSubagentRows";
import { useUIStore } from "@/stores/useUIStore";

import { WorkStatusPresence } from "../../src/ui/work-status-presence";
import { WorkStatusSubagentsSection } from "../../src/ui/work-status-subagents-section";
import { SUBAGENTS_DIRECTORY, subagentRowsOf, workStatusSubagentsSectionStates } from "../../src/ui/work-status-subagents-section.states";
import { probe } from "../probe";

const worked = (row: SubagentRow): SubagentRow => ({
  ...row,
  child: { ...row.child, time: { ...row.child.time, created: 1_000, updated: 22_000, idle: 22_000 } },
  tokens: 1_467,
});

export function WorkStatusSubagentsSectionFixture() {
  useUIStore.setState({ workStatusExpandedSections: {}, isMobile: false });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusSubagentsSectionStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorkStatusPresence.Provider value={(section, present) => probe(`${state.id}:presence:${section}:${present}`)()}><WorkStatusSubagentsSection
            testID={state.id}
            sessionId={state.parentId}
            directory={SUBAGENTS_DIRECTORY}
            rows={host.params.worked ? subagentRowsOf(state).map(worked) : subagentRowsOf(state)}
            openSubagentsPanel={(directory) => probe(`${state.id}:panel:${directory}`)()}
            openChildSession={(childId, label, childDirectory) => probe(`${state.id}:child:${childId}:${label}:${childDirectory ?? ""}`)()}
          /></WorkStatusPresence.Provider>
        </View>
      ))}
    </View>
  );
}
