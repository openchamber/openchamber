import { computed, effect, signal, Text, untracked, View, windowSize } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import type { WorkflowRun } from "@/lib/workflows/model";
import type { ChatWidth } from "@/stores/ui/types";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { t } from "../lib/i18n";
import { WorkflowRunCard, type WorkflowRunCardProps, type WorkflowRunLook } from "./workflow-run-card";
import { chatColumnWidth, columnMaxWidth } from "./chat-column-width";

export type OperatorChildWorkflowApprovalsProps = {
  sessionId: string;
  sessionWorkflowRuns?: Readonly<Partial<Record<string, readonly WorkflowRun[]>>>;
  loadRuns?: (sessionId: string) => void;
  chatWidth?: ChatWidth;
  columnInset?: (parentWidth: number) => number;
  cardProps?: Omit<WorkflowRunCardProps, "sessionId" | "runId" | "run" | "testID">;
  testID?: string;
};

const AWAITING_APPROVAL: WorkflowRunLook = { icon: "time", color: "var(--status-warning)", labelKey: "chat.workflow.state.awaitingApproval" };

function collectOperatorChildren(rootId: string, sessions: readonly Session[]): Session[] {
  const byParent = new Map<string, Session[]>();
  for (const session of sessions) {
    const parentId = session.parentID;
    if (session.id === rootId && isOperatorChildSession(session)) return [];
    if (!parentId) continue;
    const siblings = byParent.get(parentId);
    if (siblings) siblings.push(session);
    else byParent.set(parentId, [session]);
  }
  const children: Session[] = [];
  const parents = [rootId];
  const seen = new Set(parents);
  for (const parentId of parents) {
    for (const session of byParent.get(parentId) ?? []) {
      if (seen.has(session.id) || !isOperatorChildSession(session)) continue;
      seen.add(session.id);
      children.push(session);
      parents.push(session.id);
    }
  }
  return children;
}

export function OperatorChildWorkflowApprovals(props: OperatorChildWorkflowApprovalsProps) {
  const children = computed(() =>
    collectOperatorChildren(props.sessionId, useGlobalSessionsStore((state) => state.activeSessions)),
  );
  const childIds = computed(() => children().map(({ id }) => id).join("\n"));
  effect(() => {
    const load = props.loadRuns;
    const ids = childIds();
    if (load && ids) untracked(() => ids.split("\n").forEach(load));
  });
  const waiting = computed(() => children().flatMap((child) => (props.sessionWorkflowRuns?.[child.id] ?? [])
    .filter((run) => run.state === "awaiting-approval")
    .map((run) => ({ child, run }))));
  const parentWidth = signal(0);
  const inset = () => {
    if (props.columnInset) return props.columnInset(parentWidth());
    const viewportWidth = windowSize().width;
    return viewportWidth >= 1024
      ? Math.min(24, Math.max(16, parentWidth() * 0.03))
      : Math.min(16, Math.max(12, viewportWidth * 0.025));
  };

  return (
    <If when={children().length > 0}>
      <View class="w-full" onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}>
        <View
          testID={props.testID}
          class="w-full self-center"
          style={{ maxWidth: columnMaxWidth(chatColumnWidth(props.chatWidth)), paddingHorizontal: inset() }}
        >
          <Each of={waiting()} key={({ run }) => run.id}>
            {(entry) => (
              <View>
                <Text
                  testID={props.testID ? `${props.testID}-${entry().run.id}-proposer` : undefined}
                  class="w-full truncate text-[12.5px] leading-[18px] max-[1025px]:pointer-coarse:text-[16px] max-[1025px]:pointer-coarse:leading-[23px] text-muted-foreground"
                  style={{ writingDirection: "auto", textAlign: "auto" }}
                >
                  {t("chat.workflow.proposedBy", { title: entry().child.title || t("sessions.sidebar.session.untitled") })}
                </Text>
                <WorkflowRunCard
                  workflowRunLook={() => AWAITING_APPROVAL}
                  {...props.cardProps}
                  testID={props.testID ? `${props.testID}-${entry().run.id}-card` : undefined}
                  sessionId={entry().child.id}
                  runId={entry().run.id}
                  run={entry().run}
                />
              </View>
            )}
          </Each>
        </View>
      </View>
    </If>
  );
}
