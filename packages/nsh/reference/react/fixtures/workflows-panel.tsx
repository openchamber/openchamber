import { useEffect, useRef, useState } from "react";

import { WorkflowsPanel } from "@/components/chat/workflows/WorkflowsPanel";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { openWorkflowRunInPanel, useWorkflowPanelStore } from "@/lib/workflows/panel";
import { useSavedWorkflowsStore } from "@/lib/workflows/saved";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { workflowsPanelDetail, workflowsPanelFixtureState, workflowsPanelSaved, workflowsPanelSession } from "../../../src/ui/workflows-panel.states";
import type { WorkflowsPanelState } from "../../../src/ui/workflows-panel.states";

function TagControls({ state }: { state: WorkflowsPanelState }) {
  const { t } = useI18n();
  useEffect(() => {
    const frame = document.querySelector(`[data-testid="${state.id}-frame"]`);
    if (!frame) return;
    let sidebarClosed = false;
    const tag = () => {
      const panel = frame.querySelector("[data-workflows-panel]");
      panel?.firstElementChild?.setAttribute("data-testid", state.id);
      const entries = [
        ["lead", t("workflows.panel.nav.hideList")], ["lead", t("workflows.panel.nav.showList")], ["lead", t("workflows.panel.nav.back")],
        ["run-approve", t("chat.workflow.action.run")], ["run-decline", t("chat.workflow.action.decline")],
        ["run-again", t("workflows.panel.run.again")], ["saved-edit", t("workflows.panel.savedPage.edit")],
        ["saved-run", t("workflows.panel.saved.confirmAction")], ["empty-new", t("workflows.panel.empty.new")],
        ["run-script", t("workflows.panel.view.script")], ["run-progress", t("workflows.panel.view.progress")],
      ];
      const buttons = [...frame.querySelectorAll("button")];
      for (const [part, label] of entries) {
        buttons.find((button) => button.getAttribute("aria-label") === label || button.textContent?.trim() === label)?.setAttribute("data-testid", `${state.id}-${part}`);
      }
      frame.querySelector('[role="separator"]')?.setAttribute("data-testid", `${state.id}-resize`);
      if (state.sidebarClosed && !sidebarClosed) {
        const hide = buttons.find((button) => button.getAttribute("aria-label") === t("workflows.panel.nav.hideList"));
        if (hide) {
          sidebarClosed = true;
          hide.click();
        }
      }
      for (const dialog of document.querySelectorAll('[role="dialog"]')) {
        dialog.setAttribute("data-testid", `${state.id}-request-popup`);
        const footer = [...dialog.querySelectorAll("button")];
        footer.find((button) => button.textContent?.trim() === t("workflows.panel.saved.confirmAction"))?.setAttribute("data-testid", `${state.id}-request-confirm`);
        footer.find((button) => button.textContent?.trim() === t("dialog.common.actions.cancel"))?.setAttribute("data-testid", `${state.id}-request-cancel`);
        dialog.querySelector("#workflow-arg-tag")?.setAttribute("data-testid", `${state.id}-request-arg-tag-control`);
      }
    };
    tag();
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["aria-label"] });
    return () => observer.disconnect();
  }, [state, t]);
  return null;
}

export function WorkflowsPanelFixture() {
  const [state] = useState(() => workflowsPanelFixtureState(new URLSearchParams(location.search).get("case") ?? undefined));
  const finishAction = useRef<(() => void) | undefined>(undefined);
  const [setup] = useState(() => {
    const { directory } = state;
    const session = state.ownerless ? null : workflowsPanelSession;
    const scope = directory ?? "";
    const runs = state.runs.map((run) => state.ownerless && state.detailVersion ? { ...run, parentSessionId: null } : run);
    const childStores = new ChildStoreManager();
    const runtimeKey = getRuntimeKey();
    const originalFetch = window.fetch;
    window.fetch = async (request, init) => {
      const url = new URL(request instanceof Request ? request.url : String(request), location.href);
      const prefix = "/api/openchamber/workflows/";
      if (url.pathname.startsWith(prefix)) {
        const key = url.pathname.slice(prefix.length);
        if (key === "start") return Response.json({ runId: "new-run", sessionId: session ?? "ses_new_workflow" });
        if (key.endsWith("/rerun")) return Response.json({ runId: "rerun-id", sessionId: session });
        if (key.endsWith("/decline") && state.id === "workflows-panel-approval") {
          await new Promise<void>((resolve) => { finishAction.current = resolve; });
          return Response.json({});
        }
        const run = runs.find(({ id }) => id === decodeURIComponent(key));
        if (run) return Response.json(workflowsPanelDetail(state, run.id));
      }
      return originalFetch(request, init);
    };
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: state.shown, isMobile: Boolean(state.mobile), workflowsSidebarWidth: 256 });
    useSessionUIStore.setState({ currentSessionId: session, currentSessionDirectory: directory });
    useProjectsStore.setState({ projects: directory ? [{ id: "workflow-project", path: directory }] : [], activeProjectId: directory ? "workflow-project" : null });
    useGlobalSessionsStore.setState({ entityById: new Map([[workflowsPanelSession, {
      id: workflowsPanelSession, title: "Release planning", directory: scope, projectID: "workflow-project",
      time: { created: 1, updated: 2 }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }]]) });
    useSavedWorkflowsStore.setState({ byDirectory: { [scope]: state.saved }, load: async () => {} });
    useWorkflowRunsStore.setState({ byDirectory: { [scope]: "ready" }, bySession: { [session ?? ""]: { status: "ready", runs } } });
    useWorkflowPanelStore.setState({
      screenByScope: { [scope]: state.screen },
      selectedBySession: state.selectedId ? { [session ?? `directory:${scope}`]: state.selectedId } : {},
      revealed: 0,
    });
    return {
      originalFetch,
      runtime: {
        childStores, runtimeKey, sdk: opencodeClient,
        messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
        currentDirectory: { get: () => scope, subscribe: () => () => {} },
      },
    };
  });
  useEffect(() => () => { window.fetch = setup.originalFetch; }, [setup.originalFetch]);
  const { id, directory } = state;
  return (
    <I18nProvider>
      <SyncRuntimeContext.Provider value={setup.runtime}>
        <TagControls state={state} />
        {id === "workflows-panel-approval" ? <Button data-testid={`${id}-finish`} size="xs" variant="ghost" onClick={() => finishAction.current?.()}>Finish action</Button> : null}
        {id === "workflows-panel-question" && directory ? (
          <Button data-testid={`${id}-reveal`} size="xs" variant="ghost" onClick={() => openWorkflowRunInPanel(directory, workflowsPanelSession, "question-run")}>Reveal question</Button>
        ) : null}
        <div data-testid={`${id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height }}>
          <WorkflowsPanel directory={directory} />
        </div>
      </SyncRuntimeContext.Provider>
    </I18nProvider>
  );
}
