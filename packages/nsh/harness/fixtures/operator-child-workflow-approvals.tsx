import { host, signal, View } from "nsh";

import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { OperatorChildWorkflowApprovals } from "../../src/ui/operator-child-workflow-approvals";
import {
  approvalFixtureLocale,
  approvalFixtureRuns,
  operatorChildWorkflowApprovalsStates,
  type ApprovalFixtureState,
} from "../../src/ui/operator-child-workflow-approvals.states";

function ApprovalCase({ state }: { state: ApprovalFixtureState }) {
  const bySession = signal(approvalFixtureRuns(state));
  if (host.params.interactive === "1" && state.shown.includes("review")) {
    host.on("operator-child-workflow-approvals:declined", () => {
      const child = `${state.id}-child`;
      bySession.set({
        ...bySession(),
        [child]: bySession()[child].map((run) => ({ ...run, state: "declined" })),
      });
    });
  }
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <OperatorChildWorkflowApprovals
        testID={state.id}
        sessionId={state.id}
        chatWidth={state.chatWidth}
        sessionWorkflowRuns={state.status === "ready" || state.runs.length > 0 ? bySession() : undefined}
      />
    </View>
  );
}

export function OperatorChildWorkflowApprovalsFixture() {
  const states = operatorChildWorkflowApprovalsStates;
  useGlobalSessionsStore.setState({ activeSessions: states.flatMap((state) => state.sessions) });
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  void showLocale(approvalFixtureLocale);
  return (
    <View testID="fixture" class="self-start flex-row items-start gap-3 bg-background p-4 text-foreground antialiased">
      {[states.slice(0, 3), states.slice(3)].map((group) => (
        <View class="items-start gap-3">
          {group.map((state) => <ApprovalCase state={state} />)}
        </View>
      ))}
    </View>
  );
}
