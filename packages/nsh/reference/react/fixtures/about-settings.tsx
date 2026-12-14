import { useLayoutEffect, useState } from "react";

import { AboutSettings } from "@/components/sections/openchamber/AboutSettings";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider, useI18nStore } from "@/lib/i18n";
import { useUpdateStore } from "@/stores/useUpdateStore";

import { aboutSettingsState, codeFailure, codeVersion } from "../../../src/ui/about-settings.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const state = aboutSettingsState(new URLSearchParams(location.search).get("state") ?? "");
const pending = () => new Promise<Response>(() => undefined);

export function AboutSettingsFixture() {
  const [mounted, setMounted] = useState(false);
  useLayoutEffect(() => {
    const originalFetch = globalThis.fetch;
    const originalUpdate = useUpdateStore.getState();
    const remote = state.id.endsWith("-remote");
    const injected = new Map<string, PropertyDescriptor | undefined>();
    const setGlobal = (key: string, descriptor: PropertyDescriptor) => {
      injected.set(key, Object.getOwnPropertyDescriptor(window, key));
      Object.defineProperty(window, key, { ...descriptor, configurable: true });
    };
    setGlobal("__OPENCHAMBER_SURFACE__", { value: state.mobile ? "mobile" : "desktop" });
    if (state.nativePlatform) {
      const platform = state.nativePlatform;
      setGlobal("Capacitor", { value: { isNativePlatform: () => true, getPlatform: () => platform } });
    }
    if (state.runtime === "desktop") {
      setGlobal("__OPENCHAMBER_ELECTRON__", { value: { runtime: "electron" } });
      setGlobal("__OPENCHAMBER_LOCAL_ORIGIN__", { value: remote ? "https://local.example.test" : location.origin });
      setGlobal("__OPENCHAMBER_DESKTOP__", { value: {
        invoke: async (command: string) => command === "desktop_get_app_version" ? "1.7.0" : command === "desktop_get_update_channel" ? { channel: state.channel } : null,
      } });
    }
    useUpdateStore.setState({
      runtimeType: state.runtime, checking: state.checking ?? false, available: state.info?.available ?? false,
      info: state.info ?? null, error: state.error ?? null,
      checkForUpdates: async () => { useUpdateStore.setState({ checking: true }); },
    });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      switch (url.pathname) {
        case "/api/system/info": return Promise.resolve(Response.json({ openchamberVersion: state.installed, runtime: state.runtime === "web" ? "web" : "desktop" }));
        case "/api/config/settings": return Promise.resolve(Response.json({ serverUpdateChannel: state.channel }));
        case "/api/opencode/upgrade-status": return Promise.resolve(Response.json({ currentVersion: codeVersion, latestVersion: state.codeAvailable, available: Boolean(state.codeAvailable), upgrade: { supported: !state.codeUnsupported } }));
        case "/api/opencode/upgrade": {
          if (state.codePhase?.kind === "upgrading") return pending();
          if (state.codePhase?.kind === "failed") return Promise.resolve(Response.json({ success: false, error: codeFailure }, { status: 502 }));
          return Promise.resolve(Response.json({ success: true, version: state.codeAvailable }));
        }
        case "/api/openchamber/update-check": return Promise.resolve(Response.json(state.serverInfo ?? { available: false, currentVersion: state.installed }));
        case "/api/openchamber/release-notes": return Promise.resolve(Response.json({ releases: [] }));
        default: return originalFetch(input, init);
      }
    };
    setMounted(true);
    return () => {
      globalThis.fetch = originalFetch;
      useUpdateStore.setState(originalUpdate);
      for (const [key, descriptor] of injected) {
        if (descriptor) Object.defineProperty(window, key, descriptor);
        else Reflect.deleteProperty(window, key);
      }
    };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ padding: 16 }}>
          <div data-testid={state.id} dir={state.direction} className="space-y-6" style={{ width: state.width }}>
            {mounted ? <AboutSettings initialUpdateDialogOpen={state.initialDialog} /> : null}
          </div>
          <Tagger apply={(root) => {
            const scope = root.querySelector(`[data-testid="${state.id}"]`);
            const { dictionary } = useI18nStore.getState();
            const check = [...scope?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim() === dictionary["settings.openchamber.about.actions.checkForUpdates"]);
            check?.setAttribute("data-testid", `${state.id}-check`);
            const copy = scope?.querySelector(`[aria-label="${dictionary["updateDialog.actions.copyCommand"]}"]`);
            copy?.setAttribute("data-testid", `${state.id}-copy-command`);
            const names = { github: "GitHub", discord: "Discord", x: "@openchamber_dev" };
            for (const [id, name] of Object.entries(names)) {
              [...scope?.querySelectorAll("a") ?? []].find((anchor) => anchor.textContent?.trim() === name)?.setAttribute("data-testid", `${state.id}-${id}`);
            }
            const codeLabel = dictionary["settings.openchamber.about.actions.updateOpenCodeToVersion"].replace("{version}", state.codeAvailable ?? "");
            const code = [...scope?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim() === codeLabel);
            if (code && state.codePhase && !code.dataset.fixtureStarted) {
              code.dataset.fixtureStarted = "true";
              queueMicrotask(() => code.click());
            }
          }} />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
