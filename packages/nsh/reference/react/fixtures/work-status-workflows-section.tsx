import { WorkStatusWorkflowsSection } from "@/components/chat/work-status/WorkStatusWorkflowsSection";
import { I18nProvider } from "@/lib/i18n";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import type { BlockingFormRequest, BlockingPermissionRequest, PendingBlockingRequests } from "@/sync/global-blocking-requests";

import {
  workflowRowIds,
  workflowRunActionIds,
  workStatusWorkflowsSectionStates,
} from "../../../src/ui/work-status-workflows-section.states";
import { Tagger } from "./tag";

useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
useWorkflowRunsStore.setState({
  bySession: Object.fromEntries(
    workStatusWorkflowsSectionStates.map(({ sessionId, runs }) => [sessionId, { status: "ready" as const, runs: [...runs] }]),
  ),
});

const pending = (sessionID: string, wait: "permission" | "question"): PendingBlockingRequests => {
  const permission: BlockingPermissionRequest = { id: `per_${sessionID}`, sessionID, action: "bash", resources: ["git push"] };
  const form: BlockingFormRequest = { id: `form_${sessionID}`, sessionID, title: "Pick one" };
  return {
    directory: "/work/openchamber",
    permissions: wait === "permission" ? [permission] : [],
    forms: wait === "question" ? [form] : [],
    pages: [],
  };
};

useGlobalBlockingRequestsStore.setState({
  bySession: new Map(
    workStatusWorkflowsSectionStates.flatMap(({ waits }) => Object.entries(waits ?? {}).map(([session, wait]) => [session, pending(session, wait)] as const)),
  ),
});

const tagAll = (root: HTMLElement) => {
  for (const state of workStatusWorkflowsSectionStates) {
    const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
    const section = frame?.querySelector("[data-work-status-section]");
    if (!section) continue;
    section.setAttribute("data-testid", state.id);
    const rows = [...section.querySelectorAll<HTMLElement>(".text-start.rounded-md.gap-2, .text-start.rounded-md.gap-3")].filter(
      (row) => !row.closest("[data-work-status-heading]"),
    );
    const ids = workflowRowIds(state);
    rows.forEach((row, index) => {
      const id = ids[index];
      if (!id) return;
      row.setAttribute("data-testid", id);
      const item = state.runs.find((candidate) => id === `${state.id}-run-${candidate.id}`);
      if (!item) return;
      const actions = [...row.querySelectorAll("button")].filter((button) => !button.classList.contains("absolute"));
      workflowRunActionIds(state, item).forEach((actionId, actionIndex) => actions[actionIndex]?.setAttribute("data-testid", actionId));
    });
  }
};

export function WorkStatusWorkflowsSectionFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {workStatusWorkflowsSectionStates.map(({ id, width, direction, sessionId, directory }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <WorkStatusWorkflowsSection sessionId={sessionId} directory={directory} />
          </div>
        ))}
        <Tagger apply={tagAll} />
      </div>
    </I18nProvider>
  );
}
