import * as React from "react";

import { ParityProviders } from "@/components/chat/engine/native/testing/ParityProviders";
import { PendingWorkflowApprovals } from "@/components/chat/workflows/PendingWorkflowApprovals";
import { TooltipProvider } from "@/components/ui/tooltip";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import type { Part } from "@/lib/opencode/model";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { getSyncChildStores } from "@/sync/sync-refs";

import { APPROVALS_UNIT, approvalState, CHILD, childRun, childSession, DIRECTORY, OTHER, proposed, SESSION, STEP, textPart } from "../../../src/ui/pending-workflow-approvals.states";
import { Tagger } from "./tag";

const state = approvalState(new URLSearchParams(location.search).get("unit"));
const allRuns = [...state.runs, ...(state.child ? [childRun] : [])];

function setParts(parts: Part[]) {
  const store = getSyncChildStores().ensureChild(DIRECTORY, { bootstrap: false });
  store.setState((data) => ({ part: { ...data.part, [STEP]: parts } }));
}

function Fixture() {
  const { t } = useI18n();
  const [sessionId, setSessionId] = React.useState(SESSION);
  React.useLayoutEffect(() => {
    if (state.liveParts) setParts(state.liveParts);
  }, []);
  const tagParts = React.useCallback((root: HTMLElement) => {
    for (const card of root.querySelectorAll('[data-component="workflow-run"]')) {
      const name = card.firstElementChild?.querySelector("button, span")?.textContent?.trim();
      const run = allRuns.find((entry) => entry.name === name);
      if (!run) continue;
      const base = `${APPROVALS_UNIT}-${run.id}`;
      card.setAttribute("data-testid", base);
      const label = t("chat.workStatus.workflow.openRun", { name: run.name });
      for (const button of card.querySelectorAll("button")) {
        const name = button.getAttribute("aria-label");
        const text = button.textContent?.trim();
        if (name === label) button.setAttribute("data-testid", `${base}-name`);
        else if (text === t("chat.workflow.action.run")) button.setAttribute("data-testid", `${base}-approve`);
        else if (text === t("chat.workflow.action.decline")) button.setAttribute("data-testid", `${base}-decline`);
      }
    }
    const own = [...root.querySelectorAll(".chat-message-column")].find((column) => !column.querySelector("[data-operator-child-workflow]") && column.querySelector('[data-component="workflow-run"]'));
    own?.setAttribute("data-testid", APPROVALS_UNIT);
  }, [t]);
  return (
    <TooltipProvider>
      <Tagger apply={tagParts} />
      <div className="bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 720 }}>
        {state.interactive ? (
          <div className="flex flex-wrap gap-2">
            <button type="button" data-testid="publish-live-proposal" onClick={() => setParts([textPart, proposed("first")])}>Publish live proposal</button>
            <button type="button" data-testid="settle-second-approval" onClick={() => {
              const run = state.runs.find((entry) => entry.id === "second");
              if (run) useWorkflowRunsStore.getState().apply({ ...run, state: "declined" });
            }}>Decline second approval</button>
            <button type="button" data-testid="switch-approval-session" onClick={() => setSessionId(OTHER)}>Switch session</button>
          </div>
        ) : null}
        <PendingWorkflowApprovals sessionId={sessionId} messages={state.messages ?? []} directory={DIRECTORY} liveMessageIds={state.liveParts || state.interactive ? [STEP] : []} />
      </div>
    </TooltipProvider>
  );
}

export function PendingWorkflowApprovalsFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const priorRuns = useWorkflowRunsStore.getState();
    const priorSessions = useGlobalSessionsStore.getState().activeSessions;
    const priorUI = useUIStore.getState();
    useWorkflowRunsStore.setState({ bySession: {
      [SESSION]: { status: "ready", runs: [...state.runs] },
      [OTHER]: { status: "ready", runs: [] },
      [CHILD]: { status: "ready", runs: state.child ? [childRun] : [] },
    } });
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useGlobalSessionsStore.setState({ activeSessions: state.child ? [childSession] : [] });
    const runtime = { isVSCode: state.vscode ?? false };
    // SAFETY: this fixture's registered runtime is only read for the VS Code flag; ParityProviders supplies the React runtime context.
    const apis = { runtime } as RuntimeAPIs;
    registerRuntimeAPIs(apis);
    const fetch = window.fetch;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      const action = url.pathname.match(/\/api\/openchamber\/workflows\/([^/]+)\/(approve|decline)$/);
      if (!action) return fetch.call(window, input, init);
      const run = allRuns.find((entry) => entry.id === action[1]);
      if (run) useWorkflowRunsStore.getState().apply({ ...run, state: action[2] === "approve" ? "running" : "declined" });
      return Promise.resolve(Response.json({}));
    };
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(() => setReady(true));
    else setReady(true);
    return () => {
      window.fetch = fetch;
      registerRuntimeAPIs(null);
      useWorkflowRunsStore.setState(priorRuns);
      useGlobalSessionsStore.setState({ activeSessions: priorSessions });
      useUIStore.setState({ agentWorkflowFeatureAvailable: priorUI.agentWorkflowFeatureAvailable, agentWorkflowToolEnabled: priorUI.agentWorkflowToolEnabled });
    };
  }, []);
  return ready ? <ParityProviders sessionId={SESSION} directory={DIRECTORY}><Fixture /></ParityProviders> : null;
}
