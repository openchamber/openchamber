import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { OpenChamberPage } from "@/components/sections/openchamber/OpenChamberPage";
import { SettingsAvailabilityProvider } from "@/components/sections/shared/SettingsSection";
import { TooltipProvider } from "@/components/ui/tooltip";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import type { RuntimeAPIs } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { openChamberPageState, settingsAvailability } from "../../../src/ui/open-chamber-page.states";
import { PortalsInFixture } from "./portals";

const state = openChamberPageState(new URLSearchParams(location.search).get("state") ?? "");
const availability = settingsAvailability(state);
const web = createWebAPIs();
const api: RuntimeAPIs = { ...web, runtime: { ...web.runtime, platform: availability.isVSCode ? "vscode" : availability.isDesktop ? "desktop" : "web", isDesktop: availability.isDesktop, isVSCode: availability.isVSCode } };
const sdk = OpenCode.make({ baseUrl: "https://settings-fixture.test", fetch: () => new Promise<Response>(() => undefined) });

export function OpenChamberPageFixture() {
  const [ready, setReady] = useState(false);
  useLayoutEffect(() => {
    const original = globalThis.fetch;
    const previous = getRegisteredRuntimeAPIs();
    const globals = new Map<string, PropertyDescriptor | undefined>();
    const inject = (name: string, property: PropertyDescriptor) => {
      globals.set(name, Object.getOwnPropertyDescriptor(window, name));
      Object.defineProperty(window, name, { ...property, configurable: true });
    };
    registerRuntimeAPIs(api);
    inject("__OPENCHAMBER_SURFACE__", { value: availability.isMobile ? "mobile" : "desktop" });
    if (availability.isDesktop) {
      inject("__OPENCHAMBER_ELECTRON__", { value: { runtime: "electron" } });
      inject("__OPENCHAMBER_LOCAL_ORIGIN__", { value: availability.isDesktopLocalOrigin ? location.origin : "https://unconnected-fixture.test" });
    }
    if (availability.isMobile) inject("Capacitor", { value: { isNativePlatform: () => true, getPlatform: () => "ios" } });
    globalThis.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.origin);
      if (url.pathname === "/api/config/settings") return Promise.resolve(Response.json({}));
      if (url.pathname.startsWith("/api/")) return Promise.resolve(Response.json({ error: "Fixture service is unavailable" }, { status: 503 }));
      return original(input, init);
    };
    setReady(true);
    return () => {
      globalThis.fetch = original;
      registerRuntimeAPIs(previous);
      for (const [name, property] of globals) { if (property) Object.defineProperty(window, name, property); else Reflect.deleteProperty(window, name); }
    };
  }, []);
  return (
    <I18nProvider>
      <TooltipProvider>
        <RuntimeAPIContext.Provider value={api}>
          <SyncProvider sdk={sdk} directory="">
            <div style={{ padding: 16 }} dir={state.rtl ? "rtl" : "ltr"}>
              <div data-testid={state.id} style={{ width: state.width, height: 640 }}>
                {ready ? <SettingsAvailabilityProvider value={availability}><OpenChamberPage section={state.section} /></SettingsAvailabilityProvider> : null}
              </div>
              <PortalsInFixture />
            </div>
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </TooltipProvider>
    </I18nProvider>
  );
}
