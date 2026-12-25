import type { Accessor } from "nsh";

import { useWorkflowAgentWait, useWorkflowRunAction } from "@/components/chat/workflows/workflowRunPresentation";
import { openWorkflowRunInPanel } from "@/lib/workflows/panel";
import { useSessionWorkflowRuns } from "@/lib/workflows/store";

import { useHook } from "../../state/hooks/use-hook";
import type { WorkStatusSectionListProps } from "../../ui/work-status-section-list";
import type { WorkStatusWorkflowsSectionProps } from "../../ui/work-status-workflows-section";
import { agentLook, runLook } from "../../ui/workflow-run-look";

type WorkflowInputs = NonNullable<NonNullable<WorkStatusSectionListProps["sections"]>["workflows"]>;

export function createWorkStatusWorkflows(
  sessionId: Accessor<string | null>,
  openChildSession: WorkStatusWorkflowsSectionProps["openChildSession"],
): Accessor<WorkflowInputs> {
  const runs = useHook(() => useSessionWorkflowRuns(sessionId()));
  const action = useHook(() => useWorkflowRunAction());
  const openRun = (directory: string, session: string, runId: string) => void openWorkflowRunInPanel(directory, session, runId);
  const act: WorkflowInputs["onRunAction"] = (run, name) => action().act(run, name);
  return () => ({
    runs: runs(),
    pendingRunId: action().pending,
    onRunAction: act,
    openWorkflowRunInPanel: openRun,
    openChildSession,
    agentWait: useWorkflowAgentWait,
    workflowRunLook: runLook,
    workflowAgentLook: agentLook,
  });
}
