import { computed, signal, Text, View, windowSize } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { isOperatorChildSession } from "@/lib/sessionOperatorChild";
import type { WorkflowRun } from "@/lib/workflows/model";
import type { ChatWidth } from "@/stores/ui/types";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";

import { t } from "../lib/i18n";
import { WorkflowRunCard, type WorkflowRunLook } from "./workflow-run-card";

export type OperatorChildWorkflowApprovalsProps = {
  sessionId: string;
  sessionWorkflowRuns?: Readonly<Partial<Record<string, readonly WorkflowRun[]>>>;
  chatWidth?: ChatWidth;
  testID?: string;
};

const AWAITING_APPROVAL: WorkflowRunLook = { icon: "time", color: "var(--status-warning)", labelKey: "chat.workflow.state.awaitingApproval" };

function collectOperatorChildren(rootId: string, sessions: readonly Session[]): Session[] {
  if (isOperatorChildSession(sessions.find((session) => session.id === rootId))) return [];
  const children: Session[] = [];
  const parents = [rootId];
  const seen = new Set(parents);
  for (const parentId of parents) {
    for (const session of sessions) {
      if (session.parentID !== parentId || seen.has(session.id) || !isOperatorChildSession(session)) continue;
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
  const parentWidth = signal(0);
  const inset = () => {
    const viewportWidth = windowSize().width;
    return viewportWidth >= 1024
      ? Math.min(24, Math.max(16, parentWidth() * 0.03))
      : Math.min(16, Math.max(12, viewportWidth * 0.025));
  };

  return () => children().length === 0 ? null : (
    <View class="w-full" onLayout={({ bounds }) => parentWidth.set(bounds.size.width)}>
      <View
        testID={props.testID}
        class="w-full self-center"
        style={{ maxWidth: props.chatWidth === "wider" ? 1024 : 768, paddingHorizontal: inset() }}
      >
        {children().map((child) => props.sessionWorkflowRuns?.[child.id]
          ?.filter((run) => run.state === "awaiting-approval")
          .map((run) => (
            <View>
              <Text
                testID={props.testID ? `${props.testID}-${run.id}-proposer` : undefined}
                class="w-full truncate text-[12.5px] leading-[18px] text-muted-foreground"
                style={{ writingDirection: "auto", textAlign: "auto" }}
              >
                {t("chat.workflow.proposedBy", { title: child.title || t("sessions.sidebar.session.untitled") })}
              </Text>
              <WorkflowRunCard
                testID={props.testID ? `${props.testID}-${run.id}-card` : undefined}
                sessionId={child.id}
                runId={run.id}
                run={run}
                workflowRunLook={() => AWAITING_APPROVAL}
              />
            </View>
          )))}
      </View>
    </View>
  );
}
