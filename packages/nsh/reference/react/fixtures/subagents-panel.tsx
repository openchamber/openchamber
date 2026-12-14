import * as React from "react";

import { SubagentsPanel } from "@/components/chat/subagents/SubagentsPanel";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import type { FormRequest, Part, PermissionRequest, SessionStatus } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { ChildStoreManager } from "@/sync/child-store";
import { useGlobalSessionStatusStore } from "@/sync/global-session-status";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncContext, SyncRuntimeContext, type SyncSystem } from "@/sync/sync-runtime-context";
import type { State } from "@/sync/types";

import {
  SUBAGENTS_DIRECTORY, SUBAGENTS_PARENT, subagentsPanelCase, subagentsPanelForm, subagentsPanelPermission,
  subagentsPanelSession, subagentsPanelStates,
} from "../../../src/ui/subagents-panel.states";
import { Tagger } from "./tag";

type Case = ReturnType<typeof subagentsPanelCase>;

function start(state: Case): SyncSystem {
  const childStores = new ChildStoreManager();
  const directory = SUBAGENTS_DIRECTORY;
  const parent = subagentsPanelSession(SUBAGENTS_PARENT, "Parent", 0);
  const children = state.agents.map((agent) => subagentsPanelSession(agent.id, agent.title, agent.cost ?? 0, parent.id));
  const sessions = [parent, ...children];
  const observed = new Map<string, { directory: string; outcome: "failed" }>();
  const statuses: Record<string, SessionStatus> = {};
  const message: State["message"] = { [parent.id]: [] };
  const part: Record<string, Part[]> = {};
  const form: Record<string, FormRequest[]> = {};
  const permission: Record<string, PermissionRequest[]> = {};
  for (const agent of state.agents) {
    if (agent.status === "busy" || agent.status === "idle") statuses[agent.id] = { type: agent.status };
    if (agent.status === "failed") observed.set(agent.id, { directory, outcome: "failed" });
    if (agent.report) message[parent.id].push({
      id: `report-${agent.id}`, sessionID: parent.id, role: "synthetic", time: { created: 1001 }, text: agent.report,
      metadata: { source: "subagent", childID: agent.id, state: agent.status === "failed" ? "error" : "completed" },
    });
    if (agent.task) {
      const id = `task-${agent.id}`;
      message[agent.id] = [{ id, sessionID: agent.id, role: "user", time: { created: 1 } }];
      part[id] = [{ id: `${id}-text`, sessionID: agent.id, messageID: id, type: "text", text: agent.task }];
    }
    if (agent.form) form[agent.id] = [subagentsPanelForm(agent.id)];
    if (agent.permission) permission[agent.id] = [subagentsPanelPermission(agent.id)];
  }
  useProjectsStore.setState({ projects: [{ id: "fixture", path: directory }] });
  useSessionUIStore.setState({ currentSessionId: state.parent === false ? null : parent.id });
  useGlobalSessionsStore.setState({ activeSessions: sessions, entityById: new Map(sessions.map((entry) => [entry.id, entry])) });
  useGlobalSessionStatusStore.setState({ observedById: observed });
  childStores.ensureChild(directory, { bootstrap: false }).setState({
    status: "complete", session: sessions, session_status: statuses, message, part, form, permission,
  });
  if (state.rtl) useI18nStore.getState().setLocale("ar");
  // SAFETY: fixtures seed the directory stores, and no child history loader is called to render this panel.
  return {
    directory, childStores, runtimeKey: getRuntimeKey(), sdk: opencodeClient.getSdkClient(),
    currentDirectory: { get: () => directory, subscribe: () => () => {} },
  } as SyncSystem;
}

function Fixture({ state }: { state: Case }) {
  const [runtime] = React.useState(() => start(state));
  const tag = React.useCallback((root: HTMLElement) => {
    const panel = root.querySelector(`[data-testid="${state.id}-frame"]`)?.firstElementChild;
    if (!panel) return;
    panel.setAttribute("data-testid", state.id);
    if (state.agents.length > 0) panel.lastElementChild?.setAttribute("data-testid", `${state.id}-summary`);
    for (const agent of state.agents) {
      const label = agent.title.trim();
      const row = [...panel.querySelectorAll("button[aria-expanded][aria-label]")].find((button) => !label || button.getAttribute("aria-label")?.startsWith(label));
      row?.setAttribute("data-testid", `${state.id}-${agent.id}`);
      const next = row?.parentElement?.nextElementSibling;
      const details = next?.matches(".oc-tile") ? next : next?.nextElementSibling;
      if (!details?.matches(".oc-tile")) continue;
      const id = `${state.id}-${agent.id}`;
      details.setAttribute("data-testid", `${id}-details`);
      details.querySelector("button[aria-expanded]")?.setAttribute("data-testid", `${id}-task-toggle`);
      details.querySelector("pre")?.setAttribute("data-testid", `${id}-task`);
      [...details.querySelectorAll("button")].find((button) => button.textContent?.trim() === "Open session")
        ?.setAttribute("data-testid", `${id}-open`);
    }
  }, [state]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <SyncRuntimeContext.Provider value={runtime}>
          <SyncContext.Provider value={runtime}>
            <div data-testid={`${state.id}-frame`} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width ?? 400, height: 480 }}>
              <SubagentsPanel directory={state.directory} />
            </div>
            <Tagger apply={tag} />
          </SyncContext.Provider>
        </SyncRuntimeContext.Provider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

export function SubagentsPanelFixture() {
  return <Fixture state={subagentsPanelCase(new URLSearchParams(location.search).get("case") ?? "")} />;
}

export const subagentsPanelVariants = subagentsPanelStates.slice(1).map((state) => (
  [`subagents-panel-${state.id}`, () => <Fixture state={state} />] as const
));
