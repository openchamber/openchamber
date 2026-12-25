import { windowSize } from "nsh";

import { selectWorkflowsShown } from "@/lib/workflows/availability";
import type { WorkflowRun } from "@/lib/workflows/model";
import { useSessionWorkflowRuns, useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";

import type { Row } from "../../chat/rows";
import { liveWorkflowCard } from "../../chat/WorkflowCallCards";
import { phoneSurface } from "../../host/phone-surface";
import { memo, select, snapshot } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { composerColumnPadding } from "../../ui/composer-floating-panel";
import { PendingWorkflowApprovals } from "../../ui/pending-workflow-approvals";
import type { RowScope } from "./kept-chats";

export const columnInset = (width: number) => composerColumnPadding(Math.min(windowSize().width, phoneSurface() ? 1023 : Infinity), width);

const NO_RUNS: Readonly<Record<string, readonly WorkflowRun[]>> = {};

function loadRuns(sessionId: string): void {
  const { bySession, load } = snapshot(useWorkflowRunsStore);
  const status = bySession[sessionId]?.status;
  if (status !== "ready" && status !== "loading") void load(sessionId);
}

function Approvals(props: {
  sessionId: string;
  directory: string | null;
  rows: readonly Row[];
  testID?: string;
}) {
  const runs = useHook(() => useSessionWorkflowRuns(props.sessionId));
  const available = select(useUIStore, selectWorkflowsShown);
  const bySession = select(useWorkflowRunsStore, (state) => state.bySession);
  const childRuns = memo(() => available()
    ? Object.fromEntries(Object.entries(bySession()).map(([id, held]) => [id, held.runs]))
    : NO_RUNS);
  const shownRuns = memo(
    () => new Set(props.rows.flatMap((row) => row.kind === "tool" ? row.workflows?.runIds ?? [] : [])),
    (one, other) => one.size === other.size && [...one].every((id) => other.has(id)),
  );
  return (
    <PendingWorkflowApprovals
      testID={props.testID}
      sessionId={props.sessionId}
      directory={props.directory ?? undefined}
      messages={[]}
      shownRuns={shownRuns()}
      readRuns={() => runs()}
      columnInset={columnInset}
      cardProps={liveWorkflowCard}
      childApprovalsProps={{
        sessionWorkflowRuns: childRuns(),
        loadRuns: available() ? loadRuns : undefined,
        cardProps: liveWorkflowCard,
        testID: props.testID ? `${props.testID}-child` : undefined,
      }}
    />
  );
}

export function ColumnApprovals(props: { scope: Pick<RowScope, "sessionId" | "directory">; rows: readonly Row[]; testID?: string }) {
  return (
    <If when={props.scope.sessionId()}>
      {(id) => <Approvals sessionId={id()} directory={props.scope.directory()} rows={props.rows} testID={props.testID} />}
    </If>
  );
}
