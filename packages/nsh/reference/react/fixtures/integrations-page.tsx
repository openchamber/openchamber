import { useLayoutEffect, useState } from "react";

import { IntegrationsPage } from "@/components/sections/integrations/IntegrationsPage";
import { Button } from "@/components/ui/button";
import { getRegisteredRuntimeAPIs, registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useGuestOauthStore } from "@/lib/guests/oauth-store";
import { useGuestsStore } from "@/lib/guests/store";
import { I18nProvider } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useUIStore } from "@/stores/useUIStore";

import { createWebAPIs } from "../../../../web/src/api";
import { integrationsFixtureData, integrationsPageStates } from "../../../src/ui/integrations-page.states";
import type { IntegrationsPageState } from "../../../src/ui/integrations-page.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

function seedFixture(data: ReturnType<typeof integrationsFixtureData>) {
  const base = createWebAPIs();
  registerRuntimeAPIs({
    ...base,
    runtime: { platform: data.isVSCodeRuntime ? "vscode" : "web", isDesktop: false, isVSCode: data.isVSCodeRuntime },
    sourceControl: { ...base.sourceControl, authInstances: async () => [] },
    trackers: data.trackersAvailable && base.trackers ? { ...base.trackers, authStatus: async () => ({ connected: false }) } : undefined,
  });
  window.__OPENCHAMBER_SURFACE__ = data.mobileSurface ? "mobile" : "desktop";
  window.dispatchEvent(new Event("resize"));
  useEnterprisePolicyStore.setState({ status: "known", enterpriseMode: data.enterpriseMode });
  useSourceControlProviderRegistry.setState({ ordered: data.sourceControlProviders, byId: new Map(data.sourceControlProviders.map((descriptor) => [descriptor.id, descriptor])), status: "ready", holdsList: true });
  useTrackerRegistry.setState({ ordered: data.trackerDescriptors, served: data.trackerDescriptors, byId: new Map(data.trackerDescriptors.map((descriptor) => [descriptor.id, descriptor])), status: "ready", holdsList: true });
  useGuestsStore.setState({ guests: data.guests, status: data.isVSCodeRuntime ? "unsupported" : "ready", runtimeKey: getRuntimeKey() });
  useGuestOauthStore.setState({ refresh: async () => null });
  const ui = useUIStore.getState();
  ui.setIntegrationsCatalogOpen(false);
  ui.setSettingsDialogOpen(true);
}

function Fixture() {
  const [active, setActive] = useState<IntegrationsPageState>(integrationsPageStates[0]);
  const [ready, setReady] = useState(false);
  const catalogOpen = useUIStore((state) => state.isIntegrationsCatalogOpen);
  const settingsOpen = useUIStore((state) => state.isSettingsDialogOpen);

  useLayoutEffect(() => {
    const previousApi = getRegisteredRuntimeAPIs();
    const previousSurface = window.__OPENCHAMBER_SURFACE__;
    const previousFetch = window.fetch;
    const previousOauth = useGuestOauthStore.getState().refresh;
    window.fetch = (input, init) => {
      const url = new URL(input instanceof Request ? input.url : input, location.origin);
      if (url.pathname === "/api/guests") {
        return Promise.resolve(Response.json({ guests: useGuestsStore.getState().guests, unreadable: [], opencodePlugins: null }));
      }
      if (url.pathname === "/api/notifications/channels") return Promise.resolve(Response.json({ channels: [] }));
      return previousFetch(input, init);
    };
    seedFixture(integrationsFixtureData(integrationsPageStates[0].id));
    setReady(true);
    return () => {
      window.fetch = previousFetch;
      window.__OPENCHAMBER_SURFACE__ = previousSurface;
      registerRuntimeAPIs(previousApi);
      useGuestOauthStore.setState({ refresh: previousOauth });
    };
  }, []);

  const selectState = (state: IntegrationsPageState) => {
    seedFixture(integrationsFixtureData(state.id));
    setActive(state);
  };
  const data = integrationsFixtureData(active.id);
  return (
    <I18nProvider>
      <div className="flex flex-col items-start gap-2 bg-background p-4">
        <div className="flex w-[720px] flex-wrap gap-2">
          {integrationsPageStates.map((state) => (
            <Button key={state.id} data-testid={`integrations-state-${state.id}`} variant="ghost" size="xs" onClick={() => selectState(state)}>{state.label}</Button>
          ))}
        </div>
        <div data-testid={`integrations-state-selected-${active.id}`} dir={data.direction} style={{ width: active.width, height: 500 }}>
          {catalogOpen && !settingsOpen ? <span data-testid="integrations-catalog-open">Catalog open, Settings closed</span> : (
            <div data-testid="integrations-page" className="h-full">
              {ready && <IntegrationsPage key={active.id} />}
            </div>
          )}
        </div>
      </div>
      <Tagger apply={(root) => {
        const page = root.querySelector('[data-testid="integrations-page"]');
        page?.querySelector('[data-settings-item="integrations.browse"]')?.setAttribute("data-testid", "integrations-page-browse");
        page?.querySelector('[data-settings-item="integrations.first-party"]')?.setAttribute("data-testid", "integrations-page-first-party");
        page?.querySelector('[data-settings-item="integrations.extensions"]')?.setAttribute("data-testid", "integrations-page-catalog");
        page?.querySelector('[data-settings-item="integrations.guests"]')?.setAttribute("data-testid", "integrations-page-guests");
      }} />
      <PortalsInFixture />
    </I18nProvider>
  );
}

export function IntegrationsPageFixture() {
  return <Fixture />;
}
