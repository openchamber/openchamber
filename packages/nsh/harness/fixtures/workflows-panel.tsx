import { host, platform, signal, View } from "nsh";

import type { startSavedWorkflow, WorkflowRunAction } from "@/lib/workflows/api";
import type { WorkflowArgs } from "@/lib/workflows/args";
import type { WorkflowRun } from "@/lib/workflows/model";
import type { NewWorkflowDraft, NewWorkflowPreset } from "@/lib/workflows/newWorkflow";
import type { WorkflowPanelScreen } from "@/lib/workflows/panel";
import { useUIStore } from "@/stores/useUIStore";

import { Button } from "../../src/ui/button";
import { WorkflowsPanel } from "../../src/ui/workflows-panel";
import { workflowsPanelDetail, workflowsPanelFixtureState, workflowsPanelSession, workflowsPanelStates } from "../../src/ui/workflows-panel.states";
import { probe } from "../probe";

type PanelProbeValue = Parameters<typeof startSavedWorkflow>[0]
  | { scope: string; runId: string }
  | { scope: string; next: WorkflowPanelScreen }
  | { scope: string; edit: string | null; preset?: NewWorkflowPreset | null; writer?: string | null }
  | { sessionId: string; directory: string }
  | { runId: string; action: WorkflowRunAction }
  | { runId: string; scriptDirectory: string | null; args?: WorkflowArgs };

export function WorkflowsPanelFixture() {
  const state = workflowsPanelFixtureState(workflowsPanelStates.find(({ id }) => id === host.params.case)?.id);
  const { id, directory } = state;
  const screen = signal(state.screen);
  const selection = signal(state.selectedId);
  const session = signal(state.ownerless ? null : workflowsPanelSession);
  const reveal = signal(0);
  const draft = signal<NewWorkflowDraft>({ task: "", start: "manual", when: "" });
  const runs = state.runs.map((run) => state.ownerless && state.detailVersion ? { ...run, parentSessionId: null } : run);
  let finishAction: (() => void) | undefined;
  const record = (name: string, value: PanelProbeValue) => probe(`${id}:${name}:${JSON.stringify(value)}`)();
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useUIStore.setState({ workflowsSidebarWidth: 256 });
  return (
    <View testID="fixture" class="self-start items-start bg-background text-foreground">
      {id === "workflows-panel-approval" ? <Button testID={`${id}-finish`} size="xs" variant="ghost" label="Finish action" onPress={() => finishAction?.()} /> : null}
      {id === "workflows-panel-question" ? <Button testID={`${id}-reveal`} size="xs" variant="ghost" label="Reveal question" onPress={() => { reveal.set(reveal() + 1); screen.set({ kind: "run" }); }} /> : null}
      <View testID={`${id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
        <WorkflowsPanel
          testID={id}
          directory={directory}
          savedDirectory={directory}
          shown={state.shown}
          isMobile={state.mobile}
          runs={runs}
          saved={state.saved}
          sessionId={session()}
          screen={screen()}
          selectedId={selection()}
          revealed={reveal()}
          initialSidebarOpen={!state.sidebarClosed}
          titles={() => ({ deleted: false, title: "Release planning" })}
          actions={{
            select: (scope, runId) => { selection.set(runId); record("selected", { scope, runId }); },
            showScreen: (scope, next) => { screen.set(next); record("screen", { scope, next }); },
            openForm: (scope, edit, preset) => {
              if (preset) draft.set(preset);
              screen.set({ kind: "new", edit });
              record("form", { scope, edit, preset });
            },
            finishForm: (scope, edit, writer) => record("writer", { scope, edit, writer }),
            openSession: (sessionId, owner) => { session.set(sessionId); record("session", { sessionId, directory: owner }); },
          }}
          formProps={() => ({
            draft: draft(),
            patchDraft: (patch: Partial<NewWorkflowDraft>) => draft.set({ ...draft(), ...patch }),
            startNewWorkflowSession: async () => "ses_workflow_writer",
          })}
          runViewProps={(run) => ({
            runDetail: { detail: workflowsPanelDetail(state, run.id), failed: false },
            sendWorkflowRunAction: async (target: WorkflowRun, action: WorkflowRunAction) => {
              record("action", { runId: target.id, action });
              await new Promise<void>((resolve) => { finishAction = resolve; });
            },
          })}
          startSavedWorkflow={async (input) => {
            record("start", input);
            return { sessionId: input.sessionId ?? "ses_new_workflow", runId: "new-run" };
          }}
          fetchWorkflowRunDetail={async (run) => workflowsPanelDetail(state, run.id)}
          rerunWorkflowRun={async (run, input) => {
            record("rerun", { runId: run.id, ...input });
            return { runId: "rerun-id", sessionId: run.parentSessionId };
          }}
          loadSavedWorkflows={async () => state.saved}
        />
      </View>
    </View>
  );
}
