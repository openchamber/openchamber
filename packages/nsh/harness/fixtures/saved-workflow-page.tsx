import { View } from "nsh";

import type { WorkflowRun, WorkflowRunState } from "@/lib/workflows/model";

import { currentIntlLocale, t } from "../../src/lib/i18n";
import { DateTimeFormat } from "../../src/lib/i18n/intl";
import { SavedWorkflowPage } from "../../src/ui/saved-workflow-page";
import type { WorkflowRunLook } from "../../src/ui/saved-workflow-page";
import { SAVED_WORKFLOW_DIRECTORY, SAVED_WORKFLOW_OWNER_TITLE, savedWorkflowPageStates } from "../../src/ui/saved-workflow-page.states";
import { probe } from "../probe";

const ORIGIN = {
  cron: "workflows.panel.origin.cron",
  event: "workflows.panel.origin.event",
  webhook: "workflows.panel.origin.webhook",
} as const;

const LOOK = new Map<WorkflowRunState, WorkflowRunLook>([
  ["completed", { icon: "checkbox-circle", color: "var(--status-success)", labelKey: "chat.workflow.state.completed" }],
  ["failed", { icon: "close-circle", color: "var(--status-error)", labelKey: "chat.workflow.state.failed" }],
  ["running", { icon: "record-circle", color: "var(--status-info)", labelKey: "chat.workflow.state.running" }],
]);

const runTimeLabel = (at: number) => new DateTimeFormat(currentIntlLocale(), { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" }).format(at);

const runOrigin = (run: WorkflowRun) => {
  if (run.trigger) return t(ORIGIN[run.trigger.kind]);
  if (!run.parentSessionId) return t("workflows.panel.origin.none");
  return SAVED_WORKFLOW_OWNER_TITLE;
};

const formatDuration = (ms: number) => `${(ms / 1000).toFixed(1)}s`;

export function SavedWorkflowPageFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {savedWorkflowPageStates.map(({ id, width, height, direction, wide, workflow, runs }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <SavedWorkflowPage
            testID={id}
            workflow={workflow}
            directory={SAVED_WORKFLOW_DIRECTORY}
            runs={runs}
            titles={() => ({ deleted: false, title: SAVED_WORKFLOW_OWNER_TITLE })}
            wide={wide}
            onRun={probe(`${id}:run`)}
            onEdit={probe(`${id}:edit`)}
            onSelectRun={(runId) => probe(`${id}:select:${runId}`)()}
            runTimeLabel={runTimeLabel}
            runOrigin={runOrigin}
            formatDuration={formatDuration}
            workflowRunLook={(state) => LOOK.get(state) ?? { icon: "stop", labelKey: "chat.workflow.state.stopped" }}
            refreshSavedWorkflows={(directory) => probe(`${id}:refresh:${directory}`)()}
          />
        </View>
      ))}
    </View>
  );
}
