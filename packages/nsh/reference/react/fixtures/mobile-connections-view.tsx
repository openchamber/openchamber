import { useLayoutEffect, useState } from "react";

import { MobileConnectionsView } from "@/apps/MobileConnectionsView";
import { secureTokenKeyOf } from "@/apps/mobileConnections";
import { OverlayContainerContext } from "@/components/ui/overlay-container";
import { formatMessage, useI18nStore, type I18nKey } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "@/lib/runtime-switch";

import { directUrl, mobileConnectionsViewStates, primary, type MobileConnectionsViewState } from "../../../src/ui/mobile-connections-view.states";
import { LogoProviders } from "./openchamber-logo";

function install(state: MobileConnectionsViewState) {
  const key = "openchamber.mobile.connections.v1";
  const previousConnections = localStorage.getItem(key);
  const previousCapacitor = Object.getOwnPropertyDescriptor(window, "Capacitor");
  const previousEndpoint = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  const previousFetch = window.fetch;
  let scanned: (() => void) | undefined;
  if (state.scan) {
    const scanner = {
      requestPermissions: async () => ({ camera: state.scan === "permission-denied" ? "denied" : "granted" }),
      ...(state.scan === "waiting" ? {
        startScan: () => new Promise<void>((resolve) => { scanned = resolve; }),
        stopScan: async () => scanned?.(),
        addListener: () => ({ remove() {} }),
      } : {
        scan: state.scan === "unsupported" ? undefined : async () => {
          if (state.scan === "failed") throw new Error("Camera unavailable");
          const rawValue = state.scan === "invalid" ? "invalid" : state.scan === "cancelled" ? "" : directUrl;
          return { barcodes: rawValue ? [{ rawValue }] : [] };
        },
        startScan: state.scan === "unsupported" ? async () => {} : undefined,
      }),
    };
    Object.defineProperty(window, "Capacitor", { configurable: true, value: {
      isNativePlatform: () => false,
      getPlatform: () => state.scan === "waiting" ? "android" : "web",
      Plugins: { BarcodeScanner: scanner },
    } });
  }
  localStorage.setItem(key, JSON.stringify(state.connections));
  window.fetch = async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : input, location.href);
    if (url.hostname.endsWith(".example.test")) {
      if (url.pathname === "/health") {
        if (state.probe === "busy") return new Promise(() => {});
        return Response.json({}, { status: state.probe === "password" ? 200 : 503 });
      }
      if (url.pathname === "/auth/session" && state.probe === "password") return Response.json({ authenticated: false }, { status: 401 });
      return Response.json({}, { status: 404 });
    }
    if (url.origin !== location.origin || /^\/(api|auth|health)(\/|$)/.test(url.pathname)) return Response.json({}, { status: 404 });
    return previousFetch(input, init);
  };
  if (state.active) switchRuntimeEndpoint({ apiBaseUrl: directUrl, runtimeKey: secureTokenKeyOf(primary) });
  return () => {
    if (state.active) switchRuntimeEndpoint(previousEndpoint);
    window.fetch = previousFetch;
    if (previousCapacitor) Object.defineProperty(window, "Capacitor", previousCapacitor);
    else Reflect.deleteProperty(window, "Capacitor");
    if (previousConnections === null) localStorage.removeItem(key);
    else localStorage.setItem(key, previousConnections);
  };
}

function tag(frame: HTMLElement, state: MobileConnectionsViewState) {
  const msg = (key: I18nKey, params?: Record<string, string>) => formatMessage(useI18nStore.getState().dictionary, key, params);
  const buttons = [...frame.querySelectorAll("button")];
  const exact = (key: I18nKey) => buttons.find((button) => button.textContent?.trim() === msg(key));
  const includes = (key: I18nKey) => buttons.find((button) => button.textContent?.includes(msg(key)));
  const mark = (node: Element | null | undefined, part: string) => node?.setAttribute("data-testid", `${state.id}-${part}`);
  const manual = state.mode === "welcome" || !state.connections.length ? "mobile.connect.manual.toggle" : "mobile.instances.addManual";
  mark(includes(manual), "manual");
  mark(includes("mobile.connect.scanQr"), "scan");
  for (const connection of state.connections) {
    const more = buttons.find((button) => button.getAttribute("aria-label") === msg("mobile.instances.actionsAria", { label: connection.label }));
    mark(more, `actions-${connection.id}`);
    const card = more?.closest("section");
    mark(card, `card-${connection.id}`);
    const connect = card ? [...card.querySelectorAll("button")].find((button) => button !== more) : buttons.find((button) => button.textContent?.includes(connection.label));
    mark(connect, `connect-${connection.id}`);
  }
  mark(exact("mobile.instances.edit"), "edit");
  mark(exact("mobile.instances.delete") ?? buttons.find((button) => state.connections.some((connection) =>
    button.textContent?.trim() === msg("mobile.instances.confirmDeleteAria", { label: connection.label }))), "delete");
  mark(exact("mobile.connect.cancelPassword"), "cancel-password");
  mark(frame.querySelector('input[type="password"]'), "password");
  mark(frame.querySelector('form:has(input[type="password"]) button[type="submit"]'), "unlock");
  const sheet = frame.querySelector<HTMLFormElement>('form:has(input:not([type="password"]))');
  mark(sheet?.closest('[role="dialog"]'), "form");
  mark(sheet?.querySelector('button[type="submit"]'), "submit");
  mark(sheet?.querySelector('input[type="url"]'), "url");
  mark(sheet?.querySelector(`input[placeholder="${CSS.escape(msg("mobile.instances.label.placeholder"))}"]`), "label");
  mark(frame.querySelector('[role="status"]'), "notice");
  mark(frame.querySelector('img[alt="OpenChamber"]')?.parentElement, "logo");
}

function Fixture({ state }: { state: MobileConnectionsViewState }) {
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  useLayoutEffect(() => {
    if (!frame) return;
    const language = useI18nStore.getState();
    const restore = install(state);
    if (state.rtl) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    const observer = new MutationObserver(() => tag(frame, state));
    observer.observe(frame, { childList: true, subtree: true, characterData: true });
    setReady(true);
    return () => {
      observer.disconnect();
      restore();
      if (state.rtl) useI18nStore.setState(language);
    };
  }, [state, frame]);
  const mode = state.mode === "instances"
    ? { mode: "instances" as const, onActiveConnectionDeleted: () => {} }
    : { mode: "welcome" as const, notice: state.notice };
  return (
    <LogoProviders>
      <div data-testid="fixture" className="flex h-dvh w-fit flex-col">
        <div ref={setFrame} data-testid={state.id} className="min-h-0 flex-1" style={{ width: state.width }} dir={state.rtl ? "rtl" : "ltr"}>
          {ready ? <OverlayContainerContext.Provider value={frame}><MobileConnectionsView {...mode} onConnected={() => {}} /></OverlayContainerContext.Provider> : null}
        </div>
      </div>
    </LogoProviders>
  );
}

export function MobileConnectionsViewFixture() {
  return <Fixture state={mobileConnectionsViewStates[0]} />;
}

export const mobileConnectionsViewFixtures = mobileConnectionsViewStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
