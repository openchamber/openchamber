import { host, platform, signal, View } from "nsh";

import type { Part } from "@/lib/opencode/model";
import type { WorkflowRun, WorkflowRunState } from "@/lib/workflows/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PendingWorkflowApprovals, type PendingWorkflowApprovalsProps } from "../../src/ui/pending-workflow-approvals";
import { APPROVALS_UNIT, approvalState, CHILD, childRun, childSession, DIRECTORY, OTHER, proposed, SESSION, STEP, textPart } from "../../src/ui/pending-workflow-approvals.states";
import type { WorkflowRunLook } from "../../src/ui/workflow-run-card";
import { probe } from "../probe";

const LOOKS = new Map<WorkflowRunState, WorkflowRunLook>([
  ["awaiting-approval", { icon: "time", color: "var(--status-warning)", labelKey: "chat.workflow.state.awaitingApproval" }],
  ["waiting", { icon: "question", color: "var(--status-warning)", labelKey: "chat.workflow.state.waiting" }],
]);

export function PendingWorkflowApprovalsFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = approvalState(String(host.params.unit ?? ""));
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  useGlobalSessionsStore.setState({ activeSessions: state.child ? [childSession] : [] });
  const ready = signal(!state.locale);
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const runs = signal<readonly WorkflowRun[]>(state.runs);
  const own = signal(SESSION);
  const live = signal<Part[] | undefined>(state.liveParts);
  const readRuns = (sessionId: string): readonly WorkflowRun[] => sessionId === SESSION ? runs() : sessionId === CHILD && state.child ? [childRun] : [];
  const cardProps: NonNullable<PendingWorkflowApprovalsProps["cardProps"]> = {
    workflowRunLook: (key: WorkflowRunState) => LOOKS.get(key) ?? { icon: "stop", labelKey: "chat.workflow.state.stopped" },
    sendWorkflowRunAction: async (run: WorkflowRun, action: "approve" | "decline" | "stop" | "resume") => {
      probe(`action:${run.parentSessionId}:${run.id}:${action}`)();
      runs.set(runs().map((entry) => entry.id === run.id ? { ...entry, state: action === "approve" ? "running" : "declined" } : entry));
    },
    openWorkflowRunInPanel: (directory: string, owner: string, runId: string) => probe(`panel:${directory}:${owner}:${runId}`)(),
  };
  return () => ready() ? (
    <View testID="fixture" class="self-start bg-background" style={{ width: state.width ?? 720, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {state.interactive ? (
        <View class="flex-row flex-wrap gap-2">
          <Button testID="publish-live-proposal" label="Publish live proposal" onPress={() => live.set([textPart, proposed("first")])} />
          <Button testID="settle-second-approval" label="Decline second approval" onPress={() => runs.set(runs().map((run) => run.id === "second" ? { ...run, state: "declined" } : run))} />
          <Button testID="switch-approval-session" label="Switch session" onPress={() => own.set(OTHER)} />
        </View>
      ) : null}
      <PendingWorkflowApprovals
        testID={APPROVALS_UNIT}
        sessionId={own()}
        directory={DIRECTORY}
        messages={state.messages ?? []}
        liveMessageIds={state.liveParts || state.interactive ? [STEP] : []}
        readRuns={readRuns}
        readLiveParts={(ids) => new Map(ids.map((id) => [id, live() ?? []]))}
        isVSCodeRuntime={state.vscode}
        cardProps={cardProps}
        childApprovalsProps={{ sessionWorkflowRuns: { [CHILD]: state.child ? [childRun] : [] } }}
      />
    </View>
  ) : null;
}
