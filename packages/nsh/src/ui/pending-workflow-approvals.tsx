import { computed, signal, View, windowSize } from "nsh";

import type { ChatMessageEntry } from "@/components/chat/lib/turns/types";
import { scriptCards } from "@/lib/opencode/script-cards";
import { proposedWorkflowRunId } from "@/lib/opencode/tools";
import { openWorkflowQuestions, type WorkflowRun } from "@/lib/workflows/model";

import { OperatorChildWorkflowApprovals } from "./operator-child-workflow-approvals";
import { WorkflowRunCard, type WorkflowRunCardProps } from "./workflow-run-card";
import { chatColumnWidth, columnMaxWidth } from "./chat-column-width";

type OwnCardProps = Omit<WorkflowRunCardProps, "sessionId" | "runId" | "run" | "testID" | "isVSCodeRuntime">;
type ChildApprovalsProps = Omit<Parameters<typeof OperatorChildWorkflowApprovals>[0], "sessionId">;
type ReadLiveParts = (messageIds: readonly string[], directory?: string) => ReadonlyMap<string, ChatMessageEntry["parts"]>;

export type PendingWorkflowApprovalsProps = {
  sessionId: string;
  messages: readonly ChatMessageEntry[];
  shownRuns?: ReadonlySet<string>;
  liveMessageIds?: readonly string[];
  directory?: string;
  readRuns?: (sessionId: string) => readonly WorkflowRun[];
  readLiveParts?: ReadLiveParts;
  isVSCodeRuntime?: boolean;
  wider?: boolean;
  columnInset?: (parentWidth: number) => number;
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
    const shown = new Set(props.shownRuns);
    for (const message of props.messages) {
      const parts = live?.get(message.info.id);
      for (const part of parts?.length ? parts : message.parts) {
        if (part.type !== "tool") continue;
        for (const card of part.tool === "execute" ? scriptCards(part) : [part]) {
          const id = proposedWorkflowRunId(card.tool, card.state);
          if (id) shown.add(id);
        }
      }
    }
    return runs.filter((run) => !shown.has(run.id));
  });
  const parentWidth = signal(0);
  const inset = () => props.columnInset ? props.columnInset(parentWidth()) : windowSize().width >= 1024
    ? Math.min(24, Math.max(16, parentWidth() * 0.03))
    : Math.min(16, Math.max(12, windowSize().width * 0.025));
  return (
    <>
      <If when={missing().length > 0}>
        <View class="my-2 w-full" onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}>
          <View testID={props.testID} class="w-full gap-2 self-center" style={{ maxWidth: columnMaxWidth(chatColumnWidth(props.wider ? "wider" : undefined)), paddingHorizontal: inset() }}>
            <Each of={missing()} key={(run) => run.id}>
              {(run) => (
                <View class="-my-2">
                  <WorkflowRunCard
                    {...props.cardProps}
                    sessionId={props.sessionId}
                    runId={run().id}
                    run={run()}
                    isVSCodeRuntime={props.isVSCodeRuntime}
                    testID={props.testID ? `${props.testID}-${run().id}` : undefined}
                  />
                </View>
              )}
            </Each>
          </View>
        </View>
      </If>
      <OperatorChildWorkflowApprovals columnInset={props.columnInset} {...props.childApprovalsProps} sessionId={props.sessionId} />
    </>
  );
}
