import { useEffect, useState } from "react";

import CompatibleApp from "@/App";
import { Button } from "@/components/ui/button";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import { finishConfigUpdate, startConfigUpdate } from "@/lib/configUpdate";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useServerAvailabilityStore } from "@/lib/serverAvailability";
import { useConfigStore } from "@/stores/useConfigStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { appFixtureState } from "../../../src/ui/app.states";
import { Tagger } from "./tag";

const web = createWebAPIs();
const toggleMemory = () => window.dispatchEvent(new Event("openchamber:memory-debug-toggle"));

function ReferenceApp({ state }: { state: ReturnType<typeof appFixtureState> }) {
  const { id, props, width, height, direction } = state;
  const { t } = useI18n();
  const [apis] = useState(() => props.vscode ? { ...web, runtime: { ...web.runtime, isVSCode: true } } : web);
  useEffect(() => {
    if (props.memory) toggleMemory();
  }, [props.memory]);
  return (
    <div data-testid={`${id}-frame`} dir={direction} className="flex flex-col bg-background text-foreground" style={{ width, height }}>
      {props.about ? <Button data-testid={`${id}-about-trigger`} size="xs" variant="ghost" onClick={() => useUIStore.getState().setAboutDialogOpen(true)}>Open About</Button> : null}
      {props.memory ? <Button data-testid={`${id}-memory-trigger`} size="xs" variant="ghost" onClick={toggleMemory}>Toggle memory debug</Button> : null}
      <div data-fixture-app className="min-h-0 flex-1">
        <Tagger apply={(root) => {
          const frame = root.querySelector("[data-fixture-app]");
          const app = frame?.firstElementChild;
          if (!app) return;
          app.setAttribute("data-testid", id);
          const buttons = [...app.querySelectorAll("button")];
          buttons.find((button) => [t("startup.initRecovery.retry"), t("startup.initRecovery.retrying")].includes(button.textContent?.trim() ?? ""))?.setAttribute("data-testid", `${id}-retry`);
          buttons.find((button) => button.textContent?.trim() === t("opencodeCompatibility.reconnect"))?.setAttribute("data-testid", `${id}-compatibility-reconnect`);
          const title = [...app.querySelectorAll("h1")].find((entry) => entry.textContent === t("startup.initRecovery.title"));
          title?.setAttribute("data-testid", `${id}-title`);
          title?.nextElementSibling?.setAttribute("data-testid", `${id}-description`);
        }} />
        <CompatibleApp apis={apis} />
      </div>
    </div>
  );
}

export function CompatibleAppFixture() {
  const [state] = useState(() => appFixtureState(new URLSearchParams(location.search).get("case")));
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const { props } = state;
    const config = useConfigStore.getState();
    const availability = useServerAvailabilityStore.getState();
    const { isAboutDialogOpen } = useUIStore.getState();
    const electron = window.__OPENCHAMBER_ELECTRON__;
    const boot = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__");
    const originalFetch = window.fetch;
    const originalTimeout = window.setTimeout;
    const diagnostics = props.initializationRecovery?.diagnostics;
    if (props.desktop) window.__OPENCHAMBER_ELECTRON__ = { runtime: "electron" };
    if (props.outcome || props.bootInjectionStatus === "malformed") {
      Object.defineProperty(window, "__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__", { configurable: true, value: props.outcome ?? "malformed" });
    }
    window.fetch = async (input) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname === "/api/opencode/compatibility") return Response.json(props.incompatible ?? {
        state: "compatible", version: "2.0.1", installation: "external", canInstall: false,
      });
      if (url.pathname === "/health") return Response.json(diagnostics ? {
        isOpenCodeReady: false, lastOpenCodeError: diagnostics.error, opencodeBinaryResolved: diagnostics.binary,
      } : { isOpenCodeReady: true });
      if (url.pathname === "/api/version") return Response.json({
        openchamberVersion: props.initializationRecovery?.outdatedServerVersion ?? "2.0.1",
      });
      if (url.pathname.endsWith("/event")) return new Response(null, { status: 503 });
      return Response.json([], { status: 404 });
    };
    if (props.initRetryExhausted) {
      window.setTimeout = (handler, delay, ...args) => originalTimeout(
        handler,
        handler instanceof Function && handler.name === "retryInitialization" ? 6 : delay,
        ...args,
      );
    }
    const message = props.initializationRecovery?.failureMessage ?? null;
    useConfigStore.setState({
      isInitialized: props.isInitialized ?? false,
      isConnected: false,
      providersLoaded: true,
      agentsLoaded: true,
      initializeApp: async () => {},
      lastInitFailure: message ? { step: props.failure ?? "unexpected", message } : null,
    });
    useServerAvailabilityStore.setState({ unavailable: props.serverUnavailable ? "server" : null });
    useUIStore.setState({ isAboutDialogOpen: Boolean(props.about) });
    if (props.configUpdating) startConfigUpdate();
    setReady(true);
    return () => {
      window.fetch = originalFetch;
      window.setTimeout = originalTimeout;
      window.__OPENCHAMBER_ELECTRON__ = electron;
      if (boot) Object.defineProperty(window, "__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__", boot);
      else Reflect.deleteProperty(window, "__OPENCHAMBER_DESKTOP_BOOT_OUTCOME__");
      useConfigStore.setState(config);
      useServerAvailabilityStore.setState(availability);
      useUIStore.setState({ isAboutDialogOpen });
      if (props.configUpdating) finishConfigUpdate();
    };
  }, [state]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        {ready ? <ReferenceApp state={state} /> : null}
      </ThemeSystemProvider>
    </I18nProvider>
  );
}
