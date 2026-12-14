import { View } from "nsh";

import type { WorkflowRunState } from "@/lib/workflows/model";
import { useUIStore } from "@/stores/useUIStore";

import { WorkflowRunCard, type WorkflowRunLook } from "../../src/ui/workflow-run-card";
import { workflowRunCardStates } from "../../src/ui/workflow-run-card.states";
import { probe } from "../probe";

const LOOKS = new Map<WorkflowRunState, WorkflowRunLook>([
  ["awaiting-approval", { icon: "time", color: "var(--status-warning)", labelKey: "chat.workflow.state.awaitingApproval" }],
  ["running", { icon: "record-circle", color: "var(--status-info)", labelKey: "chat.workflow.state.running" }],
  ["waiting", { icon: "question", color: "var(--status-warning)", labelKey: "chat.workflow.state.waiting" }],
  ["completed", { icon: "checkbox-circle", color: "var(--status-success)", labelKey: "chat.workflow.state.completed" }],
  ["failed", { icon: "close-circle", color: "var(--status-error)", labelKey: "chat.workflow.state.failed" }],
  ["stopped", { icon: "stop", labelKey: "chat.workflow.state.stopped" }],
  ["declined", { icon: "close-circle", labelKey: "chat.workflow.state.declined" }],
]);

const workflowRunLook = (state: WorkflowRunState): WorkflowRunLook => LOOKS.get(state) ?? { icon: "stop", labelKey: "chat.workflow.state.stopped" };

export function WorkflowRunCardFixture() {
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {workflowRunCardStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <WorkflowRunCard
            testID={state.id}
            sessionId={state.sessionId}
            runId={state.runId}
            run={state.run}
            status={state.status}
            workflowRunLook={workflowRunLook}
            sendWorkflowRunAction={async (run, action) => {
              probe(`${run.id}:${action}`)();
              if (state.id.endsWith("narrow")) await new Promise<void>(() => {});
            }}
            openWorkflowRunInPanel={(directory, owner, runId) => probe(`open:${directory}:${owner}:${runId}`)()}
          />
        </View>
      ))}
    </View>
  );
}
