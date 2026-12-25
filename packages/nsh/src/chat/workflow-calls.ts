import type { ToolPart } from "@/lib/opencode/model";
import { replacesScriptRow, scriptCards } from "@/lib/opencode/script-cards";
import { isExecuteTool, proposedWorkflowRunId } from "@/lib/opencode/tools";

import { oncePer } from "./activity-summary";

export const WORKFLOW_TOOL = "openchamber_workflow";

export type WorkflowCards = { runIds: string[]; replacesRow: boolean };

export const workflowCards = oncePer((call: ToolPart, tool): WorkflowCards | undefined => {
  if (tool === WORKFLOW_TOOL) {
    const id = proposedWorkflowRunId(tool, call.state);
    return id ? { runIds: [id], replacesRow: true } : undefined;
  }
  if (!isExecuteTool(tool)) return undefined;
  const cards = scriptCards(call);
  const runIds = cards.flatMap((card) => proposedWorkflowRunId(card.tool, card.state) ?? []);
  return runIds.length > 0 ? { runIds, replacesRow: replacesScriptRow(call, cards) } : undefined;
});
