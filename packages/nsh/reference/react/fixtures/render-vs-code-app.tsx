import * as React from "react";

import { renderVSCodeApp } from "@/apps/renderVSCodeApp";
import { useConnectionRecoveryStore } from "@/components/connection/connectionRecovery";
import { Button } from "@/components/ui/button";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { useServerAvailabilityStore } from "@/lib/serverAvailability";
import type { VSCodeBootstrapConfig } from "@/lib/vscodeBootstrap";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";

import { createWebAPIs } from "../../../../web/src/api/index";
import { DIRECTORY, entryState, UNIT, unsupported } from "../../../src/ui/render-vs-code-app.states";
import { Tagger } from "./tag";

const state = entryState(new URLSearchParams(location.search).get("unit"));
const noResponse = () => new Promise<Response>(() => undefined);

function Entry() {
  const { t } = useI18n();
  const [ready, setReady] = React.useState(false);
  const transitioned = React.useRef(false);
  React.useLayoutEffect(() => {
    const web = createWebAPIs();
    const apis = {
      ...web,
      runtime: { ...web.runtime, platform: "vscode" as const, isVSCode: true },
      vscode: { executeCommand: async () => undefined, openExternalUrl: async () => undefined },
      settings: { ...web.settings, restartOpenCode: async () => { useServerAvailabilityStore.setState({ unavailable: null }); return { restarted: true }; } },
    };
    // SAFETY: This fixture supplies and restores the extension's optional bootstrap property.
    const scopedWindow = window as Window & { __VSCODE_CONFIG__?: VSCodeBootstrapConfig };
    const oldConfig = scopedWindow.__VSCODE_CONFIG__;
    const oldDirectory = useDirectoryStore.getState().currentDirectory;
    const oldAvailability = useServerAvailabilityStore.getState();
    const oldRecovery = useConnectionRecoveryStore.getState();
    const oldConnected = useConfigStore.getState().isConnected;
    const oldHealth = opencodeClient.probeHealth;
    const originalFetch = window.fetch;
    let checks = 0;
    scopedWindow.__VSCODE_CONFIG__ = { workspaceFolder: DIRECTORY, panelType: state.panelType ?? "settings", viewMode: "sidebar" };
    useDirectoryStore.setState({ currentDirectory: DIRECTORY });
    useConfigStore.setState({ isConnected: false });
    opencodeClient.probeHealth = async () => "healthy";
    window.fetch = (input, options) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);
      if (url.pathname === "/api/opencode/compatibility") {
        if (checks++ >= 2 && state.recovery === "pending") return noResponse();
        if (checks >= 3 && state.recovery === "failed") return Promise.resolve(Response.json({}, { status: 503 }));
        const compatibility = transitioned.current ? unsupported : state.compatibility;
        return compatibility ? Promise.resolve(Response.json(compatibility)) : noResponse();
      }
      if (url.pathname === "/api/opencode/install-v2" || url.pathname === "/api/config/reload") return Promise.resolve(Response.json({}, { status: 503 }));
      if (url.pathname.startsWith("/api/")) return Promise.resolve(Response.json({}));
      return originalFetch.call(window, input, options);
    };
    const boot = () => {
      renderVSCodeApp(apis);
      useServerAvailabilityStore.setState({ unavailable: state.outage ?? null, checking: state.checking === true });
      useConnectionRecoveryStore.setState({ reached: state.warm === true, actionsUnavailable: state.warm === true });
      setReady(true);
    };
    if (state.locale) void useI18nStore.getState().setLocale(state.locale).then(boot);
    else boot();
    return () => {
      window.fetch = originalFetch;
      scopedWindow.__VSCODE_CONFIG__ = oldConfig;
      useDirectoryStore.setState({ currentDirectory: oldDirectory });
      useServerAvailabilityStore.setState(oldAvailability);
      useConnectionRecoveryStore.setState(oldRecovery);
      useConfigStore.setState({ isConnected: oldConnected });
      opencodeClient.probeHealth = oldHealth;
    };
  }, []);
  const tag = React.useCallback((root: HTMLElement) => {
    const app = root.querySelector("#root");
    const heading = [...(app?.querySelectorAll("h1") ?? [])].find((h) => [t("opencodeCompatibility.outdatedTitle"), t("opencodeCompatibility.title")].includes(h.textContent ?? ""));
    const gate = heading?.closest("section");
    gate?.closest(".overlay-scrollbar-wrapper")?.setAttribute("data-testid", `${UNIT}-compatibility`);
    const actions = [...(gate?.querySelectorAll("button") ?? [])];
    actions.find((b) => b.textContent?.trim() === t("opencodeCompatibility.reconnect"))?.setAttribute("data-testid", `${UNIT}-compatibility-check`);
    const outage = root.querySelector('[role="alertdialog"]');
    outage?.setAttribute("data-testid", `${UNIT}-outage-dialog`);
    const options = [...root.querySelectorAll("button")].find((b) => b.textContent?.trim() === t("connection.unavailable.options"));
    options?.setAttribute("data-testid", `${UNIT}-outage-options`);
  }, [t]);
  return (
    <div className="flex flex-col bg-background" dir={state.locale === "ar" ? "rtl" : "ltr"} style={{ width: state.width ?? 640, height: 460 }}>
      <Tagger apply={tag} />
      {state.recheck && ready ? (
        <div className="flex gap-2"><Button size="sm" data-testid={`${UNIT}-change`} onClick={() => { transitioned.current = true; window.dispatchEvent(new Event("openchamber:connection-status")); }}>Connection changed</Button></div>
      ) : null}
      <div className="relative min-h-0 flex-1"><div id="root" data-testid={UNIT} className="relative h-full min-h-0 w-full" /></div>
    </div>
  );
}

export function RenderVSCodeAppFixture() {
  return <I18nProvider><Entry /></I18nProvider>;
}
