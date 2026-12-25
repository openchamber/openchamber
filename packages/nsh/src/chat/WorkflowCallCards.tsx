import type { JSX } from "nsh";

import { answerWorkflowQuestion, sendWorkflowRunAction } from "@/lib/workflows/api";
import { openWorkflowRunInPanel } from "@/lib/workflows/panel";
import { useSessionWorkflowRuns, useWorkflowRunsStore } from "@/lib/workflows/store";

import { select } from "../state/bind";
import { useHook } from "../state/hooks/use-hook";
import { WorkflowRunCard, type WorkflowRunCardProps } from "../ui/workflow-run-card";
import { runLook } from "../ui/workflow-run-look";
import type { WorkflowCards } from "./workflow-calls";

export const liveWorkflowCard = {
  workflowRunLook: runLook,
  sendWorkflowRunAction,
  answerWorkflowQuestion,
  openWorkflowRunInPanel: (directory, ownerKey, runId) => { void openWorkflowRunInPanel(directory, ownerKey, runId); },
} satisfies Partial<WorkflowRunCardProps>;

function WorkflowCallCards(props: { sessionId: string; runIds: readonly string[] }) {
  const runs = useHook(() => useSessionWorkflowRuns(props.sessionId));
  const status = select(useWorkflowRunsStore, (state) => state.bySession[props.sessionId]?.status);
  return (
    <Each of={props.runIds} key={(id) => id}>
      {(id) => (
        <WorkflowRunCard
          {...liveWorkflowCard}
          inMessage
          sessionId={props.sessionId}
          runId={id()}
          run={runs().find((run) => run.id === id()) ?? null}
          status={status()}
          testID={`workflow-call-${id()}`}
        />
      )}
    </Each>
  );
}

export function withWorkflowCards(cards: () => WorkflowCards | undefined, sessionId: () => string, row: () => JSX.Element): JSX.Element {
  return (
    <>
      <If when={!cards()?.replacesRow}>{row()}</If>
      <If when={cards()}>{(shown) => <WorkflowCallCards sessionId={sessionId()} runIds={shown().runIds} />}</If>
    </>
  );
}
