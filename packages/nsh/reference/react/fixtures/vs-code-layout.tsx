import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { VSCodeLayout } from "@/components/layout/VSCodeLayout";
import { setWorkStatusColumn, useRightSlotStore } from "@/components/layout/rightSlot";
import { Toaster } from "@/components/ui/sonner";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { I18nProvider, useI18n, useI18nStore } from "@/lib/i18n";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider, useChildStoreManager } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { first, refused, second, vscodeLayoutState, vscodeRoot } from "../../../src/ui/vs-code-layout.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = vscodeLayoutState(new URLSearchParams(location.search).get("state") ?? "");
const api = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: "https://vscode-fixture.test", fetch: (request) => {
  const url = new URL(request.url);
  if (url.pathname.endsWith("/message")) {
    const id = url.pathname.includes(second.id) ? second.id : first.id;
    return Promise.resolve(Response.json([{ info: { id: `fixture-${id}`, sessionID: id, role: "user", time: { created: 1 } },
      parts: [{ id: `part-${id}`, sessionID: id, messageID: `fixture-${id}`, type: "text", text: `${id} Chat transcript` }] }]));
  }
  return new Promise<Response>(() => undefined);
} });

function Layout() {
  const [ready, setReady] = useState(false);
  const stores = useChildStoreManager();
  const { t } = useI18n();
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const ui = useUIStore.getState();
    const display = useSessionDisplayStore.getState();
    const sessions = useSessionUIStore.getState();
    const globalSessions = useGlobalSessionsStore.getState();
    const config = useConfigStore.getState();
    const slot = useRightSlotStore.getState();
    const configKey = "__VSCODE_CONFIG__";
    const connectionKey = "__OPENCHAMBER_CONNECTION__";
    const globals = [configKey, connectionKey].map((name) => [name, Object.getOwnPropertyDescriptor(window, name)] as const);
    Object.defineProperty(window, configKey, { configurable: true, value: { viewMode: state.mode, sessionTabs: state.only, workspaceFolders: [vscodeRoot], workspaceFolder: vscodeRoot, initialSessionId: state.target ? second.id : null } });
    Object.defineProperty(window, connectionKey, { configurable: true, value: { status: state.target ? "connected" : "disconnected" } });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname.startsWith("/api/")) return Promise.resolve(Response.json({}));
      return original(input, init);
    };
    useUIStore.setState({ isSidebarOpen: state.sidebarOpen, sidebarWidth: 280, runOverviewKey: null,
      workStatusPanelEnabled: state.enabled, workStatusPanelFits: state.fits, workStatusOverlayOpen: false });
    setWorkStatusColumn(state.reserved, false);
    const stopWorkStatus = useUIStore.subscribe((next, previous) => {
      if (next.workStatusPanelEnabled !== previous.workStatusPanelEnabled) setWorkStatusColumn(state.reserved && next.workStatusPanelEnabled, false);
    });
    useSessionDisplayStore.setState({ showArchivedSessions: state.archived });
    useConfigStore.setState({ isInitialized: state.target, isConnected: state.target, providersLoaded: state.target, agentsLoaded: state.target, activateDirectory: async () => undefined });
    const local = stores.ensureChild(vscodeRoot, { bootstrap: false });
    local.setState({ session: state.target ? [] : [first, second] });
    for (const entry of [first, second]) stores.ensureChild(entry.directory, { bootstrap: false }).setState({ session: [entry] });
    useGlobalSessionsStore.setState({ activeSessions: [first, second], archivedSessions: [], entityById: new Map([[first.id, first], [second.id, second]]) });
    useSessionUIStore.setState({ currentSessionId: state.session, currentSessionDirectory: state.session ? vscodeRoot : null,
      newSessionDraft: { ...sessions.newSessionDraft, open: state.draft }, updateSessionTitle: async (id, title) => {
        if (state.failure) throw new Error(refused);
        local.setState((value) => ({ session: value.session.map((session) => session.id === id ? { ...session, title } : session) }));
      } });
    const switchSession = (event: KeyboardEvent) => {
      if (event.key !== "F8") return;
      const id = useSessionUIStore.getState().currentSessionId === first.id ? second.id : first.id;
      useSessionUIStore.setState({ currentSessionId: id });
    };
    window.addEventListener("keydown", switchSession);
    if (state.dir === "rtl") void useI18nStore.getState().setLocale("ar").then(() => setReady(true));
    else setReady(true);
    return () => {
      globalThis.fetch = original;
      for (const [name, property] of globals) { if (property) Object.defineProperty(window, name, property); else Reflect.deleteProperty(window, name); }
      window.removeEventListener("keydown", switchSession);
      stopWorkStatus();
      useUIStore.setState(ui); useSessionDisplayStore.setState(display); useSessionUIStore.setState(sessions);
      useGlobalSessionsStore.setState(globalSessions); useConfigStore.setState(config);
      useRightSlotStore.setState(slot);
    };
  }, [stores]);
  return <div style={{ padding: 16 }} dir={state.dir}>
    <div data-testid={`${state.id}-frame`} style={{ width: state.width, height: 620, position: "relative" }}>
      {ready ? <VSCodeLayout /> : null}
      <div data-testid={`${state.id}-outside`} style={{ position: "absolute", bottom: 0, insetInlineEnd: 0, width: 20, height: 20 }} />
    </div>
    <Toaster position="top-center" />
    <Tagger apply={(root) => {
      const frame = root.querySelector(`[data-testid="${state.id}-frame"]`);
      const layout = frame?.querySelector(".h-full.w-full.bg-background");
      if (!layout) return;
      layout.setAttribute("data-testid", state.id);
      const labels = {
        actions: t("header.sessionActions.openAria"), switcher: t("sessions.switcher.openAria"), back: t("vscodeLayout.actions.backToSessionsAria"),
        "rename-save": t("sessions.sidebar.session.rename.save"), "rename-cancel": t("sessions.sidebar.session.rename.cancel"),
        "work-toggle": t("header.workStatusPanel.toggleAria"), resize: t("vscodeLayout.actions.resizeSessionsSidebarAria"),
        archived: t("sessions.sidebar.header.displayMode.showArchived"),
      };
      for (const [part, name] of Object.entries(labels)) {
        [...layout.querySelectorAll("[aria-label]")].find((node) => node.getAttribute("aria-label") === name)?.setAttribute("data-testid", `${state.id}-${part}`);
      }
      const sidebar = [...layout.querySelectorAll("[aria-label]")].find((node) => [t("vscodeLayout.actions.hideSessionsAria"), t("vscodeLayout.actions.showSessionsAria")].includes(node.getAttribute("aria-label") ?? ""));
      sidebar?.setAttribute("data-testid", `${state.id}-toggle-sidebar`);
      layout.querySelector("[data-session-rename-form] input")?.setAttribute("data-testid", `${state.id}-rename-field`);
      [...document.querySelectorAll('[role="menuitem"]')].find((node) => node.textContent?.trim() === t("sessions.sidebar.session.menu.rename"))?.setAttribute("data-testid", `${state.id}-rename-action`);
    }} />
    <PortalsInFixture />
  </div>;
}

export function VSCodeLayoutFixture() {
  return <I18nProvider><ThemeSystemProvider><TooltipProvider><RuntimeAPIContext.Provider value={api}>
    <SyncProvider sdk={sdk} directory={vscodeRoot}><Layout /></SyncProvider>
  </RuntimeAPIContext.Provider></TooltipProvider></ThemeSystemProvider></I18nProvider>;
}
