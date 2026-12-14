import { useLayoutEffect, useState } from "react";

import { ConnectionNoticeHost } from "@/components/connection/ConnectionNoticeHost";
import { ServerUnavailableScreen } from "@/components/connection/ServerUnavailableScreen";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { TooltipProvider } from "@/components/ui/tooltip";
import { useI18nStore } from "@/lib/i18n";
import { subscribeRuntimeEndpointChanged, switchRuntimeEndpoint } from "@/lib/runtime-switch";
import { useServerAvailabilityStore } from "@/lib/serverAvailability";
import { useConfigStore } from "@/stores/useConfigStore";

import { serverUnavailableState } from "../../../src/ui/server-unavailable-screen.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const actions = {
  "Restart OpenChamber": "restart", "Restart OpenCode": "restart", "Check again": "retry", "Copy logs": "logs", "Use another server": "servers",
};

function tagControls(root: HTMLElement) {
  root.querySelector("[role=alertdialog]")?.setAttribute("data-testid", "unavailable-dialog");
  root.querySelector("[data-connection-notice]")?.setAttribute("data-testid", "unavailable-notice");
  root.querySelector("[data-connection-notice] summary")?.setAttribute("data-testid", "unavailable-options");
  for (const button of root.querySelectorAll("button")) {
    const id = Object.entries(actions).find(([label]) => label === button.textContent?.trim())?.[1];
    if (id) button.setAttribute("data-testid", `unavailable-${id}`);
  }
}

export function ServerUnavailableScreenFixture() {
  const state = serverUnavailableState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    if (state.localDesktop || state.remoteDesktop) window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" };
    if (state.vsCode) Object.defineProperty(window, "__VSCODE_CONFIG__", { value: {}, configurable: true });
    if (state.native) Object.defineProperty(window, "Capacitor", { value: { isNativePlatform: () => true }, configurable: true });
    if (state.localDesktop || state.remoteDesktop || state.native) switchRuntimeEndpoint({ apiBaseUrl: state.localDesktop ? location.origin : "http://192.0.2.10:2606", runtimeKey: state.localDesktop ? "local" : "remote-fixture" });
    const fetchReal = window.fetch.bind(window);
    window.fetch = async (input, init) => {
      const path = new URL(input instanceof Request ? input.url : String(input), location.href).pathname;
      if (path === "/health") return Response.json({ isOpenCodeReady: true });
      if (path.startsWith("/api/")) return new Response(null, { status: 503 });
      return fetchReal(input, init);
    };
    useConfigStore.setState({ isConnected: false, connectionPhase: state.warm ? "reconnecting" : "connecting" });
    useConnectionRecoveryStore.setState({ reached: state.warm ?? false });
    useServerAvailabilityStore.setState({ unavailable: state.unavailable, checking: state.checking ?? false });
    const switchFailure = (event: KeyboardEvent) => {
      if (state.warm && (event.metaKey || event.ctrlKey) && event.shiftKey && event.key.toLowerCase() === "u") {
        event.preventDefault();
        useServerAvailabilityStore.setState({ unavailable: "opencode" });
      }
    };
    window.addEventListener("keydown", switchFailure);
    const stop = subscribeRuntimeEndpointChanged(() => useServerAvailabilityStore.setState({ unavailable: null, checking: false }));
    void (state.locale ? useI18nStore.getState().setLocale(state.locale) : Promise.resolve(true)).then(() => setReady(true));
    return () => {
      stop();
      window.removeEventListener("keydown", switchFailure);
    };
  }, [state]);
  return (
    <LogoProviders>
      <TooltipProvider>
        <Tagger apply={tagControls} />
        <div dir={state.direction ?? "ltr"} style={{ width: state.width ?? 650, height: 550 }}>
          <textarea data-testid="draft" defaultValue="Unsent reply" />
          {state.host ? <div data-testid="composer-notice"><ConnectionNoticeHost /></div> : null}
          {ready ? <ServerUnavailableScreen apis={{ settings: { restartOpenCode: async () => ({ restarted: true }) } }} reprobe={state.reprobe ? async () => undefined : undefined} warmOnly={state.warmOnly} /> : null}
        </div>
      </TooltipProvider>
    </LogoProviders>
  );
}
