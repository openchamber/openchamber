import { useEffect, useLayoutEffect, useState } from "react";

import { SessionGoalRow } from "@/components/chat/SessionGoalRow";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import type { SessionGoalPayload } from "@/lib/sessionGoalMetadata";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useUIStore } from "@/stores/useUIStore";
import { ChildStoreManager } from "@/sync/child-store";
import { replaceGlobalSessionStatusById } from "@/sync/global-session-status";
import { setActionRefs } from "@/sync/session-actions";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { setSyncRefs } from "@/sync/sync-refs";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { sessionGoalRowStates } from "../../../src/ui/session-goal-row.states";
import { PortalsInFixture } from "./portals";

const directory = "/session-goal-fixture";
const waiting = sessionGoalRowStates.find(({ props }) => props.waitingForSubagents)?.props.sessionId ?? undefined;
const childId = "ses_goal_fixture_child";

function session(id: string, goal?: SessionGoalPayload | null, parentID?: string): Session {
  return {
    id, parentID, projectID: "project", directory, title: id, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 0, updated: 1 },
    metadata: goal ? { openchamber: { goal: { ...goal } } } : undefined,
  };
}

function createFixtureRuntime() {
  const childStores = new ChildStoreManager({ seedsSessions: () => false });
  const sdk = opencodeClient.getSdkClient();
  const runtimeKey = getRuntimeKey();
  return {
    childStores, sdk, runtimeKey,
    currentDirectory: { get: () => directory, subscribe: () => () => {} },
    messageLoader: new SessionMessageLoader(childStores, { sdk: opencodeClient, runtimeKey }),
  };
}

function mockGoalRequests() {
  const fallback = window.fetch;
  const goals = new Map(sessionGoalRowStates.flatMap(({ props }) => (
    props.sessionId && props.goal ? [[props.sessionId, props.goal] as const] : []
  )));
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    const objective = /^\/api\/goals\/objective\/([^/]+)$/.exec(url.pathname);
    if (objective) {
      const state = sessionGoalRowStates.find(({ props }) => props.sessionId === objective[1]);
      if (!state?.props.objectiveContent) return new Promise<Response>(() => {});
      return Response.json({ content: state.props.objectiveContent });
    }

    const metadata = /^\/api\/openchamber\/sessions\/([^/]+)\/metadata$/.exec(url.pathname);
    if (metadata) {
      const id = metadata[1];
      const current = goals.get(id);
      const action = sessionGoalRowStates.find(({ props }) => props.sessionId === id)?.actionResult;
      if (action === "pending") return new Promise<Response>(() => {});
      if (action === "failure" || !current) return new Response(null, { status: 500 });
      const request = new Request(input, init);
      const body: { patch: { openchamber: { goal: Partial<SessionGoalPayload> } } } = await request.json();
      const next = { ...current, ...body.patch.openchamber.goal };
      goals.set(id, next);
      return Response.json({ metadata: { openchamber: { goal: next } } });
    }

    const record = /^\/api\/session\/([^/]+)$/.exec(url.pathname);
    if (record && goals.has(record[1])) {
      return Response.json({ ...session(record[1], goals.get(record[1])), location: { directory } });
    }
    if (/^\/api\/session\/[^/]+\/interrupt$/.test(url.pathname)) {
      return Response.json({ interrupted: true });
    }
    return fallback(input, init);
  };
  return () => { window.fetch = fallback; };
}

function GoalFrames() {
  const { t } = useI18n();
  useLayoutEffect(() => {
    const root = document.getElementById("fixture");
    if (!root) return;
    const tag = () => {
      const popup = document.querySelector('[data-slot="tooltip-content"][data-open]');
      for (const { id, props } of sessionGoalRowStates) {
        const row = root.querySelector(`[data-testid="${id}-frame"] > [role="group"]`);
        if (!row) continue;
        row.setAttribute("data-testid", id);
        const trigger = row.querySelector('[data-slot="tooltip-trigger"]');
        trigger?.setAttribute("data-testid", `${id}-tooltip-trigger`);
        const button = trigger?.querySelector("button");
        button?.setAttribute("data-testid", `${id}-action`);
        row.querySelector(":scope > [dir=auto]")?.setAttribute("data-testid", `${id}-objective`);
        const usage = row.querySelector(":scope > .tabular-nums");
        if (usage?.getClientRects().length) usage.setAttribute("data-testid", `${id}-usage`);
        else usage?.removeAttribute("data-testid");
        const status = row.children[2];
        const actionText = button?.textContent;
        const goalStatus = status?.querySelector("[data-spinner]") || actionText === t("chat.goal.action.pause")
          ? "active"
          : status?.textContent === t("chat.goal.row.pausedHint") ? "paused" : props.goal?.status;
        status?.setAttribute("data-testid", `${id}-status-${goalStatus}`);
        if (trigger?.hasAttribute("data-popup-open")) popup?.setAttribute("data-testid", `${id}-tooltip`);
      }
      const notice = document.querySelector("[data-sonner-toast][data-type=error]");
      if (notice) {
        const id = "session-goal-row-action-failed";
        notice.setAttribute("data-testid", id);
        notice.querySelector("[data-icon]")?.setAttribute("data-testid", `${id}-icon`);
        notice.querySelector("[data-title]")?.setAttribute("data-testid", `${id}-title`);
        notice.querySelector("[data-button]")?.setAttribute("data-testid", `${id}-action`);
        notice.querySelector("[data-close-button]")?.setAttribute("data-testid", `${id}-close`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, {
      childList: true, subtree: true, characterData: true, attributes: true, attributeFilter: ["data-popup-open", "data-open"],
    });
    tag();
    root.querySelector<HTMLButtonElement>('[data-testid="session-goal-row-busy-action"]')?.click();
    return () => observer.disconnect();
  }, [t]);

  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: "48px 16px 16px" }}>
      {sessionGoalRowStates.map(({ id, width, direction, props }) => {
        const style = { width, "--oc-ui-start": direction === "rtl" ? "right" : "left" };
        return (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={style}>
            <SessionGoalRow sessionId={props.sessionId} directory={props.directory} />
          </div>
        );
      })}
    </div>
  );
}

export function SessionGoalRowFixture() {
  const [runtime] = useState(createFixtureRuntime);
  const [ready, setReady] = useState(false);

  useEffect(() => {
    let active = true;
    const restoreRequests = mockGoalRequests();
    const enabled = useUIStore.getState().sessionGoalEnabled;
    useUIStore.setState({ sessionGoalEnabled: true });
    const sessions = sessionGoalRowStates.flatMap(({ props }) => props.sessionId ? [session(props.sessionId, props.goal)] : []);
    sessions.push(session(childId, null, waiting));
    const session_status = Object.fromEntries(sessionGoalRowStates.flatMap(({ props }) => (
      props.sessionId && props.sessionStatus ? [[props.sessionId, props.sessionStatus] as const] : []
    )));
    runtime.childStores.ensureChild(directory, { bootstrap: false }).setState({ session: sessions, session_status });
    setSyncRefs(runtime.sdk, runtime.childStores, directory);
    setActionRefs(runtime.childStores, () => directory);
    useGlobalSessionsStore.getState().upsertSessions(sessions);
    replaceGlobalSessionStatusById(new Map([[childId, { status: { type: "busy" }, directory }]]));
    void useI18nStore.getState().setLocale("fr").then((loaded) => { if (loaded && active) setReady(true); });

    return () => {
      active = false;
      restoreRequests();
      useUIStore.setState({ sessionGoalEnabled: enabled });
      replaceGlobalSessionStatusById(new Map());
      runtime.messageLoader.dispose();
      runtime.childStores.disposeAll();
    };
  }, [runtime]);

  return (
    <SyncRuntimeContext.Provider value={runtime}>
      <I18nProvider>
        <TooltipProvider>
          <PortalsInFixture />
          {ready ? <GoalFrames /> : null}
          <Toaster />
        </TooltipProvider>
      </I18nProvider>
    </SyncRuntimeContext.Provider>
  );
}
