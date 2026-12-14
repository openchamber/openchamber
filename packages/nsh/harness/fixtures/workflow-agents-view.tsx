import { View } from "nsh";

import { WorkflowAgentsView } from "../../src/ui/workflow-agents-view";
import { WORKFLOW_AGENTS_VIEW_FRAME, WORKFLOW_AGENTS_VIEW_ID, workflowAgentsViewRun } from "../../src/ui/workflow-agents-view.states";
import { probe } from "../probe";

export function WorkflowAgentsViewFixture() {
  return (
    <View testID="fixture" class="self-start bg-background p-4 text-foreground antialiased">
      <View testID={`${WORKFLOW_AGENTS_VIEW_ID}-frame`} style={WORKFLOW_AGENTS_VIEW_FRAME}>
        <WorkflowAgentsView
          testID={WORKFLOW_AGENTS_VIEW_ID}
          run={workflowAgentsViewRun}
          directory="/work/openchamber"
          fetchAgentDetail={async (_run, key) => ({ key, prompt: `Prompt for ${key}`, result: undefined })}
          openChildSession={(sessionId) => probe(`open:${sessionId}`)()}
        />
      </View>
    </View>
  );
}
