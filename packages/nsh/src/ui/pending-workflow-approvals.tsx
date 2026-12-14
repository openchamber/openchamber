import { computed, View, windowSize } from "nsh";

import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import { proposedWorkflowRunId } from "@/lib/opencode/tools";
import { openWorkflowQuestions, type WorkflowRun } from "@/lib/workflows/model";

import { OperatorChildWorkflowApprovals } from "./operator-child-workflow-approvals";
import { WorkflowRunCard, type WorkflowRunCardProps } from "./workflow-run-card";

type OwnCardProps = Omit<WorkflowRunCardProps, "sessionId" | "runId" | "run" | "testID" | "isVSCodeRuntime">;
type ChildApprovalsProps = Omit<Parameters<typeof OperatorChildWorkflowApprovals>[0], "sessionId">;
type ReadLiveParts = (messageIds: readonly string[], directory?: string) => ReadonlyMap<string, ChatMessageEntry["parts"]>;

export type PendingWorkflowApprovalsProps = {
  sessionId: string;
  messages: readonly ChatMessageEntry[];
  liveMessageIds?: readonly string[];
  directory?: string;
  readRuns?: (sessionId: string) => readonly WorkflowRun[];
  readLiveParts?: ReadLiveParts;
  isVSCodeRuntime?: boolean;
  wider?: boolean;
  cardProps?: OwnCardProps;
  childApprovalsProps?: ChildApprovalsProps;
  testID?: string;
};

const NO_LIVE_MESSAGES: readonly string[] = [];
const NO_RUNS: readonly WorkflowRun[] = [];

export function PendingWorkflowApprovals(props: PendingWorkflowApprovalsProps) {
  const pending = computed(() => (props.readRuns?.(props.sessionId) ?? NO_RUNS).filter((run) => run.state === "awaiting-approval"
    || (openWorkflowQuestions(run).length > 0 && (run.origin !== "panel" || props.isVSCodeRuntime))));
  const missing = computed(() => {
    const runs = pending();
    if (!runs.length) return NO_RUNS;
    const live = props.readLiveParts?.(props.liveMessageIds ?? NO_LIVE_MESSAGES, props.directory);
    const shown = new Set<string>();
    for (const message of props.messages) {
      const parts = live?.get(message.info.id);
      for (const part of parts?.length ? parts : message.parts) {
        if (part.type !== "tool") continue;
        const id = proposedWorkflowRunId(part.tool, part.state);
        if (id) shown.add(id);
      }
    }
    return runs.filter((run) => !shown.has(run.id));
  });
  const padding = () => Math.min(16, Math.max(12, windowSize().width * 0.025));
  return (
    <>
      {missing().length > 0 ? (
        <View testID={props.testID} class="w-full self-center" style={{ maxWidth: props.wider ? 1024 : 768, paddingHorizontal: padding() }}>
          <Each of={missing()} key={(run) => run.id}>
            {(run) => (
              <WorkflowRunCard
                {...props.cardProps}
                sessionId={props.sessionId}
                runId={run().id}
                run={run()}
                isVSCodeRuntime={props.isVSCodeRuntime}
                testID={props.testID ? `${props.testID}-${run().id}` : undefined}
              />
            )}
          </Each>
        </View>
      ) : null}
      <OperatorChildWorkflowApprovals {...props.childApprovalsProps} sessionId={props.sessionId} />
    </>
  );
}
