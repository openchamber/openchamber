import { token, View } from "nsh";

import { WorkStatusWorkflowsSection } from "../../src/ui/work-status-workflows-section";
import type { WorkflowStateLook } from "../../src/ui/work-status-workflows-section";
import {
  fixtureAgentLooks,
  fixtureRunLooks,
  fixtureWaitLooks,
  workStatusWorkflowsSectionStates,
} from "../../src/ui/work-status-workflows-section.states";
import type { FixtureLook } from "../../src/ui/work-status-workflows-section.states";
import { probe } from "../probe";

const look = ({ icon, colorToken, labelKey }: FixtureLook): WorkflowStateLook => ({
  icon,
  labelKey,
  color: colorToken ? token(colorToken) : undefined,
});

export function WorkStatusWorkflowsSectionFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workStatusWorkflowsSectionStates.map(({ id, width, direction, sessionId, directory, runs, waits }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WorkStatusWorkflowsSection
            testID={id}
            sessionId={sessionId}
            directory={directory}
            runs={runs}
            workflowRunLook={(state) => look(fixtureRunLooks[state])}
            workflowAgentLook={(state, wait) => look(wait ? fixtureWaitLooks[wait] : fixtureAgentLooks[state])}
            agentWait={(agentSession) => (agentSession ? waits?.[agentSession] ?? null : null)}
            onRunAction={(run, action) => probe(`${id}:${action}:${run.id}`)()}
            openWorkflowRunInPanel={(_directory, _session, runId) => probe(`${id}:panel:${runId}`)()}
            openChildSession={(childId) => probe(`${id}:child:${childId}`)()}
          />
        </View>
      ))}
    </View>
  );
}
