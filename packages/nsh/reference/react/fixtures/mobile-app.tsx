import { useLayoutEffect, useRef, useState } from "react";

import { markAppBootReady } from "@/apps/appBootReady";
import { MobileApp } from "@/apps/MobileApp";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { Button } from "@/components/ui/button";
import { useI18n } from "@/lib/i18n";
import { finishConfigUpdate, startConfigUpdate } from "@/lib/configUpdate";
import { getRuntimeApiBaseUrl, getRuntimeKey, initializeRuntimeEndpoint } from "@/lib/runtime-switch";
import { openMobileWorkspace } from "@/lib/mobileWorkspaceTabs";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { MOBILE_APP_ID, MOBILE_FIXTURE_MACHINE, mobileAppStates } from "../../../src/ui/mobile-app.states";
import type { MobileFixture } from "../../../src/ui/mobile-app.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";

const ID = MOBILE_APP_ID;
const api = createWebAPIs();
const key = "openchamber.mobile.connections.v1";
const origin = "https://mobile-fixture.example.test";

function Scene({ state }: { state: MobileFixture }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const app = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const originalConfig = useConfigStore.getState();
    const originalUI = useUIStore.getState();
    const originalRecovery = useConnectionRecoveryStore.getState();
    const originalFetch = window.fetch;
    const originalWidth = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const originalHeight = Object.getOwnPropertyDescriptor(window, "innerHeight");
    const originalCapacitor = Object.getOwnPropertyDescriptor(window, "Capacitor");
    const originalFonts = Object.getOwnPropertyDescriptor(document.fonts, "ready");
    const saved = localStorage.getItem(key);
    const previousEndpoint = getRuntimeApiBaseUrl();
    const previousRuntime = getRuntimeKey();
    Object.defineProperty(window, "innerWidth", { configurable: true, value: state.width });
    Object.defineProperty(window, "innerHeight", { configurable: true, value: state.height });
    if (state.native) Object.defineProperty(window, "Capacitor", { configurable: true, value: { isNativePlatform: () => true, getPlatform: () => "ios" } });
    if (state.fontsReady === false) Object.defineProperty(document.fonts, "ready", { configurable: true, value: new Promise<FontFaceSet>(() => {}) });
    else markAppBootReady();
    const connections = state.machine || state.endpoint ? [{ id: "fixture", label: MOBILE_FIXTURE_MACHINE, candidates: [{ kind: "direct", url: origin }], lastUsedAt: 1 }] : [];
    localStorage.setItem(key, JSON.stringify(connections));
    const path = state.endpoint ? origin : "";
    initializeRuntimeEndpoint({ apiBaseUrl: path, runtimeKey: `fixture-${state.name}` });
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
      if (url.pathname === "/health" || url.pathname === "/auth/session") {
        if (state.waiting || (state.endpoint && !state.connected)) return new Promise<Response>(() => {});
        return state.connected ? Response.json({ ok: true, authenticated: true }) : Response.json({ error: "Offline" }, { status: 503 });
      }
      if (url.hostname === "mobile-fixture.example.test" || url.pathname.startsWith("/api/")) {
        return Response.json({ error: "No fixture response" }, { status: 404 });
      }
      return originalFetch(input, init);
    };
    useConfigStore.setState({
      isConnected: Boolean(state.connected),
      isInitialized: Boolean(state.connected || state.reconnecting),
      connectionPhase: state.reconnecting ? "reconnecting" : state.connected ? "connected" : "connecting",
      initializeApp: async () => {},
      loadProviders: async () => {},
      loadAgents: async () => {},
    });
    useUIStore.setState({ isolatedSpacesEnabled: Boolean(state.spaces), overviewFeatureAvailable: true });
    useConnectionRecoveryStore.setState({ reached: Boolean(state.connected || state.reconnecting) });
    if (state.updating) startConfigUpdate();
    setReady(true);
    return () => {
      const restore = (target: Window | FontFaceSet, property: string, previous: PropertyDescriptor | undefined) =>
        previous ? Object.defineProperty(target, property, previous) : Reflect.deleteProperty(target, property);
      restore(window, "innerWidth", originalWidth);
      restore(window, "innerHeight", originalHeight);
      restore(window, "Capacitor", originalCapacitor);
      restore(document.fonts, "ready", originalFonts);
      window.fetch = originalFetch;
      if (saved === null) localStorage.removeItem(key);
      else localStorage.setItem(key, saved);
      useConfigStore.setState(originalConfig);
      useUIStore.setState(originalUI);
      useConnectionRecoveryStore.setState(originalRecovery);
      if (state.updating) finishConfigUpdate();
      initializeRuntimeEndpoint({ apiBaseUrl: previousEndpoint, runtimeKey: previousRuntime });
    };
  }, [state]);
  useLayoutEffect(() => {
    const tag = () => {
      const frame = app.current;
      const main = frame?.querySelector("main");
      const shell = frame?.querySelector(".oc-mobile-app-shell");
      const container = shell?.parentElement ?? main ?? frame?.firstElementChild;
      container?.setAttribute("data-testid", ID);
      shell?.setAttribute("data-testid", `${ID}-shell`);
      if (shell) main?.parentElement?.setAttribute("data-testid", `${ID}-chat`);
      const sidebars = shell?.querySelectorAll(":scope > aside");
      if (state.layout) sidebars?.[0]?.setAttribute("data-testid", `${ID}-sidebar`);
      if (state.layout === "one-panel" || state.layout === "two-panels") sidebars?.[1]?.setAttribute("data-testid", `${ID}-workspace`);
      for (const button of frame?.querySelectorAll("button") ?? []) {
        if (button.textContent?.trim() === t("mobile.connect.cancelPassword")) button.setAttribute("data-testid", `${ID}-cancel`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [ready, state, t]);
  return <div data-testid={`${ID}-frame`} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width, height: state.height, display: "flex", flexDirection: "column" }}>
    {state.connected || state.reconnecting ? <div style={{ display: "flex", gap: 4 }}>
      <Button size="xs" data-testid={`${ID}-sessions`} onClick={() => app.current?.querySelector<HTMLButtonElement>(`button[aria-label="${t("mobile.sessions.openSheetAria")}"]`)?.click()}>Open sessions</Button>
      <Button size="xs" data-testid={`${ID}-open-workspace`} onClick={() => openMobileWorkspace({ tab: "files" })}>Open workspace</Button>
      <Button size="xs" data-testid={`${ID}-settings`} onClick={() => useUIStore.getState().setSettingsDialogOpen(true)}>Open settings</Button>
    </div> : null}
    <div ref={app} style={{ flex: 1, minHeight: 0 }}>{ready ? <MobileApp apis={api} /> : null}</div>
  </div>;
}

function Fixture() {
  const { setLocale } = useI18n();
  const [state, setState] = useState(mobileAppStates[0]);
  return <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 8 }}>
    <PortalsInFixture />
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {mobileAppStates.map((entry) => <Button key={entry.name} data-testid={`${ID}-state-${entry.name}`} size="xs" onClick={() => setState(entry)}>{entry.name}</Button>)}
      <Button size="xs" data-testid={`${ID}-arabic`} onClick={() => void setLocale("ar")}>العربية</Button>
    </div>
    <Scene key={state.name} state={state} />
  </div>;
}

export function MobileAppFixture() {
  return <LogoProviders><Fixture /></LogoProviders>;
}
