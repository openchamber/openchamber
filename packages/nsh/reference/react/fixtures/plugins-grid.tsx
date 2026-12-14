import * as React from "react";

import { PluginsGrid } from "@/components/sections/plugins/PluginsGrid";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PluginStoreContext } from "@/hooks/usePluginPageStore";
import { opencodeClient } from "@/lib/opencode/client";
import { createPluginsStore, getPluginsScopeKey } from "@/stores/usePluginsStore";

import { pluginsGridStates, pluginsID } from "../../../src/ui/plugins-grid.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const directory = (state: string) => `/fixtures/plugins/${state}`;

const tag = (root: HTMLElement) => {
  for (const { id, entries, files } of pluginsGridStates) {
    const prefix = pluginsID(id);
    const frame = root.querySelector(`[data-testid="${prefix}-frame"]`);
    frame?.querySelector("input")?.setAttribute("data-testid", `${prefix}-search`);
    frame?.querySelector('button[class*="w-7"]')?.setAttribute("data-testid", `${prefix}-refresh`);
    const switches = frame?.querySelectorAll('[role="switch"]');
    for (const control of switches ?? []) {
      const label = control.getAttribute("aria-label");
      const entry = [...(entries ?? []), ...(files ?? [])].find((item) => label?.startsWith(`${"spec" in item ? item.spec : item.fileName}:`));
      if (entry) {
        control.setAttribute("data-testid", `${prefix}-${entry.id}-switch`);
        control.parentElement?.querySelector("button.cursor-help")?.setAttribute("data-testid", `${prefix}-${entry.id}-hint`);
      }
    }
  }
};

function GridFrame({ state }: { state: typeof pluginsGridStates[number] }) {
  const [value] = React.useState(() => {
    const config = () => directory(state.id);
    const scope = getPluginsScopeKey(config());
    const store = createPluginsStore(config, true);
    store.setState({
      entries: state.entries ?? [], files: state.files ?? [], registryInfo: state.registry ?? {},
      runtime: state.state === "idle" ? { kind: "idle" } : state.state === "failed" ? { kind: "failed", scope } : { kind: "ready", scope, plugins: state.runtime ?? [] },
      isLoadingRegistry: state.refreshing === true,
      loadPlugins: async () => true, loadRegistryInfo: async () => true, checkUpdates: async () => true,
      setEntryEnabled: async (id, enabled) => {
        store.setState((previous) => ({ entries: previous.entries.map((entry) => entry.id === id ? { ...entry, switchState: enabled ? "on" : "off" } : entry) }));
        return { ok: true };
      },
    });
    return { directory: config, store };
  });
  return (
    <div data-testid={`${pluginsID(state.id)}-frame`} dir={state.direction} style={{ width: state.width, height: 465, display: "flex", flexDirection: "column" }}>
      <PluginStoreContext.Provider value={value}>
        <PluginsGrid onAdd={() => undefined} onDelete={() => undefined} />
      </PluginStoreContext.Provider>
    </div>
  );
}

export function PluginsGridFixture() {
  const [ready, setReady] = React.useState(false);
  React.useLayoutEffect(() => {
    const original = opencodeClient.getIntegrationPolicies;
    opencodeClient.getIntegrationPolicies = async (path) => {
      if (path === directory("error")) throw new Error("Fixture policy read failed");
      if (path === directory("allow")) return [{ resource: "plugin:*", effect: "allow", path: "/managed/policy.json" }];
      if (path === directory("deny")) return [
        { resource: "plugin:file-layer", effect: "deny", path: "/data/opencode.managed.json" },
        { resource: "plugin:env-layer", effect: "deny", path: null },
        { resource: "plugin:users-rule", effect: "deny", path: "/config/opencode.json" },
        { resource: "plugin:users-*", effect: "deny", path: null },
      ];
      return [];
    };
    setReady(true);
    return () => { opencodeClient.getIntegrationPolicies = original; };
  }, []);
  return (
    <LogoProviders>
      <TooltipProvider>
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {ready ? pluginsGridStates.map((state) => <GridFrame key={state.id} state={state} />) : null}
        </div>
      </TooltipProvider>
    </LogoProviders>
  );
}
