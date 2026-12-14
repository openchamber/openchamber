import { WorkflowAgentsView } from "@/components/chat/workflows/WorkflowAgentsView";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";

import { WORKFLOW_AGENTS_VIEW_FRAME, WORKFLOW_AGENTS_VIEW_ID, workflowAgentsViewRun } from "../../../src/ui/workflow-agents-view.states";

export function WorkflowAgentsViewFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }}>
          <div data-testid={`${WORKFLOW_AGENTS_VIEW_ID}-frame`} style={WORKFLOW_AGENTS_VIEW_FRAME}>
            <div data-testid={WORKFLOW_AGENTS_VIEW_ID} style={{ height: "100%" }}>
              <WorkflowAgentsView run={workflowAgentsViewRun} directory="/work/openchamber" />
            </div>
          </div>
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
