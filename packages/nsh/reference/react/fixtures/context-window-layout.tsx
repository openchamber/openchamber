import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { ContextWindowLayout } from "@/components/layout/ContextWindowLayout";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useContextWindowStore } from "@/lib/contextWindow/store";
import { useI18nStore } from "@/lib/i18n";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider, useChildStoreManager } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { contextDirectory, contextSession, contextWindowState } from "../../../src/ui/context-window-layout.states";
import type { ContextWindowState } from "../../../src/ui/context-window-layout.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;
const sdk = OpenCode.make({ baseUrl: "http://context-fixture.test", fetch: async () => new Response(null, { status: 503 }) });

function tag(root: HTMLElement) {
  const page = root.querySelector('[data-testid="fixture"] > [data-page-scroll-lock="true"]');
  page?.setAttribute("data-testid", "context-window");
  const row = page?.querySelector("[data-workspace-row]");
  row?.parentElement?.setAttribute("data-testid", "context-window-workspace");
  const center = page?.querySelector("[data-workspace-center]");
  center?.setAttribute("data-testid", "context-window-center");
  center?.querySelector(":scope > .pointer-events-none")?.setAttribute("data-testid", "context-window-empty");
  const header = page?.querySelector('header[data-theme-part="header"]');
  header?.setAttribute("data-testid", "context-window-header");
  header?.querySelector(":scope > span")?.setAttribute("data-testid", "context-window-title");
  page?.querySelector('[aria-label="Return the panel to the chat window"]')?.setAttribute("data-testid", "context-window-rail-window");
}

function ReferenceCase({ state }: { state: ContextWindowState }) {
  const manager = useChildStoreManager();
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const ui = useUIStore.getState();
    ui.moveContextSurfaceToZone("file", state.sideOpen ? "left" : "bottom");
    if (state.directory && (state.centerOpen || state.sideOpen)) ui.openContextPanelTab(state.directory, { mode: "file" });
    if (state.side) useUIStore.setState({ desktopWindowControlsPosition: state.side });
    useContextWindowStore.setState({ followedDirectory: state.directory ?? null });
    if (state.title) {
      useSessionUIStore.setState({ currentSessionId: contextSession, currentSessionDirectory: state.directory ?? contextDirectory });
      manager.ensureChild(state.directory ?? contextDirectory, { bootstrap: false }).setState({
        session: [{
          id: contextSession, title: state.title, projectID: "project", directory: state.directory ?? contextDirectory,
          cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
        }],
      });
    }
    void (state.locale ? useI18nStore.getState().setLocale(state.locale) : Promise.resolve()).then(() => setReady(true));
  }, [state, manager]);
  return (
    <div
      data-testid="fixture" dir={state.locale ? "rtl" : "ltr"}
      style={{ width: state.width, height: 470 }}
      className="[&>div[data-page-scroll-lock]]:h-full"
    >
      {ready ? <ContextWindowLayout /> : null}
    </div>
  );
}

export function ContextWindowLayoutFixture() {
  const url = new URL(location.href);
  const state = contextWindowState(url.searchParams.get("state") ?? url.hash.slice(1));
  const [apis] = useState(() => {
    url.searchParams.set("contextWindow", "fixture-context-owner");
    history.replaceState(null, "", url);
    if (state.platform) {
      window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron", nativeFrame: state.platform === "linux" };
      Object.defineProperty(window, "__OPENCHAMBER_PLATFORM__", { value: state.platform, configurable: true });
      Object.defineProperty(window, "__OPENCHAMBER_MACOS_MAJOR__", { value: state.macosMajor ?? 0, configurable: true });
    }
    window.close = noop;
    return createWebAPIs();
  });
  return (
    <LogoProviders>
      <RuntimeAPIContext.Provider value={apis}>
        <SyncProvider sdk={sdk} directory={state.directory ?? contextDirectory}>
          <TooltipProvider>
            <PortalsInFixture />
            <Tagger apply={tag} />
            <ReferenceCase state={state} />
          </TooltipProvider>
        </SyncProvider>
      </RuntimeAPIContext.Provider>
    </LogoProviders>
  );
}
