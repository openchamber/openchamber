import { useLayoutEffect, useState } from "react";

import { VSCodeApp } from "@/apps/VSCodeApp";
import { formatMessage, useI18nStore } from "@/lib/i18n";
import { dict as arabic } from "@/lib/i18n/messages/ar";
import type { RuntimeAPIs } from "@/lib/api/types";
import { useConfigStore } from "@/stores/useConfigStore";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useUIStore } from "@/stores/useUIStore";
import { openSessionFromToast } from "@/sync/session-navigation";
import { createWebAPIs } from "../../../../web/src/api/index";

import { closeFailure, sessionId, vsCodeAppStates, type VSCodeAppState } from "../../../src/ui/vs-code-app.states";
import { LogoProviders } from "./openchamber-logo";

function Fixture({ state }: { state: VSCodeAppState }) {
  const [ready, setReady] = useState(false);
  const [frame, setFrame] = useState<HTMLDivElement | null>(null);
  const [apis] = useState<RuntimeAPIs>(() => ({
    ...createWebAPIs(),
    runtime: { platform: "vscode", isVSCode: true, isDesktop: false, label: "VS Code Extension" },
    vscode: state.missingActions ? undefined : {
      executeCommand: async (command) => {
        if (state.failReady && command === "openchamber.settingsReady") throw new Error(closeFailure);
      },
      openExternalUrl: async () => {},
    },
  }));
  useLayoutEffect(() => {
    if (!frame) return;
    const width = Object.getOwnPropertyDescriptor(window, "innerWidth");
    const bootstrap = Object.getOwnPropertyDescriptor(window, "__VSCODE_CONFIG__");
    const runtime = Object.getOwnPropertyDescriptor(window, "__OPENCHAMBER_RUNTIME_APIS__");
    const previousDirectory = useDirectoryStore.getState().currentDirectory;
    const previousOpen = useUIStore.getState().isSettingsDialogOpen;
    const previousDefaults = useConfigStore.getState().loadSessionDefaults;
    const originalFetch = window.fetch;
    const language = useI18nStore.getState();
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.href);
      return url.origin !== location.origin || /^\/(api|auth|health)(\/|$)/.test(url.pathname)
        ? Promise.resolve(Response.json({}, { status: 503 }))
        : originalFetch(input, init);
    };
    Object.defineProperty(window, "innerWidth", { configurable: true, value: state.width });
    Object.defineProperty(window, "__VSCODE_CONFIG__", { configurable: true, value: {
      panelType: state.panelType,
      workspaceFolder: state.workspace,
      workspaceFolders: state.workspace ? [{ name: "Project", path: state.workspace }] : [],
    } });
    Object.defineProperty(window, "__OPENCHAMBER_RUNTIME_APIS__", { configurable: true, value: apis });
    useDirectoryStore.setState({ currentDirectory: state.workspace ?? "" });
    useConfigStore.setState({ loadSessionDefaults: async () => true });
    if (state.rtl) useI18nStore.setState({ locale: "ar", dictionary: arabic });
    window.dispatchEvent(new Event("resize"));
    const tag = () => {
      frame.firstElementChild?.setAttribute("data-testid", state.id);
      const close = formatMessage(useI18nStore.getState().dictionary, "settings.view.actions.closeSettings");
      [...frame.querySelectorAll("button")].find((button) => button.getAttribute("aria-label") === close)?.setAttribute("data-testid", `${state.id}-close`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(frame, { subtree: true, childList: true });
    setReady(true);
    return () => {
      observer.disconnect();
      for (const [key, descriptor] of [["innerWidth", width], ["__VSCODE_CONFIG__", bootstrap], ["__OPENCHAMBER_RUNTIME_APIS__", runtime]] as const) {
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
      window.fetch = originalFetch;
      useDirectoryStore.setState({ currentDirectory: previousDirectory });
      useUIStore.getState().setSettingsDialogOpen(previousOpen);
      useConfigStore.setState({ loadSessionDefaults: previousDefaults });
      if (state.rtl) useI18nStore.setState(language);
      window.dispatchEvent(new Event("resize"));
    };
  }, [apis, frame, state]);
  return (
    <LogoProviders>
      <div data-testid="fixture">
        {state.panelType === "settings" ? (
          <div className="flex gap-2">
            <button type="button" data-testid={`${state.id}-close-state`} onClick={() => useUIStore.getState().setSettingsDialogOpen(false)}>Close through settings state</button>
            <button type="button" data-testid={`${state.id}-open-session`} onClick={() => openSessionFromToast(sessionId, state.workspace ?? "")}>Open the session from a toast</button>
          </div>
        ) : null}
        <div ref={setFrame} data-testid={`${state.id}-frame`} style={{ width: state.width, height: 620 }} dir={state.rtl ? "rtl" : "ltr"}>
          {ready ? <VSCodeApp apis={apis} /> : null}
        </div>
      </div>
    </LogoProviders>
  );
}

export function VSCodeAppFixture() {
  return <Fixture state={vsCodeAppStates[0]} />;
}

export const vsCodeAppFixtures = vsCodeAppStates.slice(1).map((state) => [state.id, () => <Fixture state={state} />] as const);
