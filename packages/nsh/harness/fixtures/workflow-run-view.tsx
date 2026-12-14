import { host, View } from "nsh";
import { workflowRunDetailSchema } from "@/lib/workflows/model";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { DateTimeFormat } from "../../src/lib/i18n/intl";
import { Toaster } from "../../src/ui/sonner";
import { WorkflowRunView } from "../../src/ui/workflow-run-view";
import { runDetailResponse, workflowRunViewState } from "../../src/ui/workflow-run-view.states";
import { probe } from "../probe";

export function WorkflowRunViewFixture() {
  const state = workflowRunViewState(String(host.params.state ?? ""));
  const detail = state.noDetail || state.detailFails ? null : workflowRunDetailSchema.parse(runDetailResponse(state));
  const date = new DateTimeFormat("en", { month: "short", day: "numeric", hour: "2-digit", minute: "2-digit" });
  useSessionUIStore.setState({ setCurrentSession: (id, directory) => probe(`select:${id}:${directory}`)() });
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={{ width: state.width ?? 720, height: 650, direction: state.direction ?? "ltr" }}>
      <WorkflowRunView
        testID="run-view"
        run={state.run}
        directory="/repo"
        savedDirectory="/repo"
        sessionId={state.otherOwner ? "other" : "owner"}
        titles={() => state.ownerDeleted ? { deleted: true } : { deleted: false, title: "Release planning" }}
        wide={state.wide}
        toolbarFit={state.fit}
        runDetail={{ detail, failed: state.detailFails ?? false }}
        createdLabel={date.format(state.run.createdAt)}
        durationLabel={state.run.endedAt ? "3.0s" : null}
        onDetailWanted={(run, directory, wanted) => probe(`detail:${run.id}:${directory}:${String(wanted)}`)()}
        onRunAgain={(run, result) => probe(`again:${run.id}:${result?.runId ?? ""}`)()}
        sendWorkflowRunAction={async (run, action) => {
          probe(`action:${run.id}:${action}`)();
          if (state.holdAction) await new Promise<void>(() => undefined);
        }}
        deleteWorkflowRun={async (run) => {
          probe(`delete:${run.id}`)();
          if (state.deleteFails) throw new Error("Could not delete the workflow run");
        }}
        onOpenOwner={(owner, run, directory) => probe(`owner:${owner}:${run}:${directory}`)()}
      />
      <Toaster />
    </View>
  );
}
