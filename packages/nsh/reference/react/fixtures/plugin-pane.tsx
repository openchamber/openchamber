import { PluginPane } from "@/components/layout/PluginPane";
import { useGuestsStore } from "@/lib/guests/store";
import { opencodeClient } from "@/lib/opencode/client";
import { SyncProvider } from "@/sync/sync-context";

import { PLUGIN_PANE_GUESTS, PLUGIN_PANE_READY_GRANT, pluginPaneStates } from "../../../src/ui/plugin-pane.states";
import { LogoProviders } from "./openchamber-logo";
import { Tagger } from "./tag";

const pageFetch = window.fetch.bind(window);
window.fetch = (input, init) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes("/api/guests/fixture-ready/frame-grant")) return Promise.resolve(Response.json(PLUGIN_PANE_READY_GRANT));
  if (url.includes("/api/guests/") || url.includes("/api/guest-files/")) return Promise.reject(new TypeError("offline"));
  return pageFetch(input, init);
};

const catalog = new URLSearchParams(location.search).get("catalog") === "loading" ? "loading" : "ready";
useGuestsStore.setState({ status: catalog, guests: catalog === "ready" ? PLUGIN_PANE_GUESTS : [] });

function tag(root: HTMLElement) {
  for (const { id } of pluginPaneStates) {
    const pane = root.querySelector(`[data-testid="${id}-frame"]`)?.firstElementChild;
    if (!pane) continue;
    pane.setAttribute("data-testid", id);
    pane.querySelector("button")?.setAttribute("data-testid", `${id}-retry`);
  }
}

export function PluginPaneFixture() {
  return (
    <LogoProviders>
      <SyncProvider sdk={opencodeClient.getSdkClient()} directory="">
        <Tagger apply={tag} />
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {pluginPaneStates.map((state) => (
            <div key={state.id} data-testid={`${state.id}-frame`} dir={state.direction} style={{ width: state.width, height: state.height, display: "flex", flexDirection: "column" }}>
              <PluginPane mode={`plugin:${state.guestId}`} surface={state.surface} />
            </div>
          ))}
        </div>
      </SyncProvider>
    </LogoProviders>
  );
}
