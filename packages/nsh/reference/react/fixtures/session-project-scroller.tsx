import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { SessionProjectScroller } from "@/components/session/sidebar/projects/SessionProjectScroller";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { SyncProvider } from "@/sync/sync-context";
import type { RuntimeAPIs } from "@/lib/api/types";

import { createWebAPIs } from "../../../../web/src/api/index";
import { scrollerFixtureInput, scrollerState } from "../../../src/ui/session-project-scroller.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = scrollerState(new URLSearchParams(location.search).get("state") ?? "");
const web = createWebAPIs();
const api: RuntimeAPIs = { ...web, runtime: { ...web.runtime, platform: state.vscode ? "vscode" : "web", isVSCode: state.vscode } };
const sdk = OpenCode.make({ baseUrl: "https://scroller-fixture.test", fetch: () => new Promise<Response>(() => undefined) });

function Scroller() {
  const [shown, setShown] = useState(0);
  const [ready, setReady] = useState(false);
  const { t } = useI18n();
  useLayoutEffect(() => {
    const fetch = globalThis.fetch;
    const previous = getRegisteredRuntimeAPIs();
    registerRuntimeAPIs(api);
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      return url.pathname.startsWith("/api/") ? Promise.resolve(Response.json({})) : fetch(input, init);
    };
    if (state.dir === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => { globalThis.fetch = fetch; registerRuntimeAPIs(previous); };
  }, []);
  const { model, view, actions } = scrollerFixtureInput(state, shown, setShown);
  return <div className="bg-sidebar" style={{ padding: 16 }} dir={state.dir}>
    <div data-testid={`${state.id}-frame`} style={{ display: "flex", width: state.width, height: 480 }}>
      {ready ? <SessionProjectScroller model={{ ...model, emptyState: <span>{t("sessions.sidebar.sections.empty")}</span>,
        searchEmptyState: <span>{t("sessions.sidebar.group.empty.noArchivedSessions")}</span> }} view={view} actions={actions} /> : null}
    </div>
    <Tagger apply={(root) => {
      const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
      const scroller = frame?.firstElementChild;
      if (!scroller) return;
      scroller.setAttribute("data-testid", state.id);
      const parts = {
        "show-control-more": t("sessions.sidebar.group.showMore"), "show-control-fewer": t("sessions.sidebar.group.showFewer"),
        "status-retry": t("sessions.sidebar.group.empty.retry"), "status-trust": t("sessions.sidebar.group.empty.reviewTrust"),
        "status-grant": t("sessions.sidebar.group.empty.grantAccess"),
      };
      const controls = [...scroller.querySelectorAll("button")];
      for (const [key, title] of Object.entries(parts)) {
        controls.find((node) => node.textContent?.trim() === title)?.setAttribute("data-testid", `${state.id}-${key}`);
      }
    }} />
    <PortalsInFixture />
  </div>;
}

export function SessionProjectScrollerFixture() {
  return <I18nProvider><ThemeSystemProvider><TooltipProvider><RuntimeAPIContext.Provider value={api}>
    <SyncProvider sdk={sdk} directory=""><Scroller /></SyncProvider>
  </RuntimeAPIContext.Provider></TooltipProvider></ThemeSystemProvider></I18nProvider>;
}
