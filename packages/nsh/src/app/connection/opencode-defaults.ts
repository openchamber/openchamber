import { cleanup } from "nsh";

import { opencodeClient } from "@/lib/opencode/client";
import { fromDirectoryKey } from "@/stores/config/directories";
import type { ConfigStore } from "@/stores/config/types";
import { useConfigStore } from "@/stores/useConfigStore";

import { captureRuntimeInstance } from "../../state/runtime-switch";

type Catalog = Pick<ConfigStore["directoryScoped"][string], "agents" | "providers">;

export function followOpenCodeDefaults(): void {
  const read = new Map<string, Catalog>();
  let connections = 0;

  const follow = (state: ConfigStore) => {
    for (const key of read.keys()) if (!state.directoryScoped[key]) read.delete(key);
    if (!state.isConnected) return;
    for (const [key, catalog] of Object.entries(state.directoryScoped)) {
      const directory = fromDirectoryKey(key);
      if (!directory || !catalog.providersLoaded || !catalog.agentsLoaded) continue;
      const known = read.get(key);
      if (known?.agents === catalog.agents && known.providers === catalog.providers) continue;
      const asked: Catalog = { agents: catalog.agents, providers: catalog.providers };
      read.set(key, asked);
      const sameRuntime = captureRuntimeInstance();
      const connection = connections;
      const current = () => sameRuntime() && read.get(key) === asked;
      void opencodeClient.getConfig(directory).then((config) => {
        if (current()) useConfigStore.getState().applyOpenCodeConfigDefaults(directory, "nshCatalog", config);
      }, () => {
        if (!current()) return;
        read.delete(key);
        if (connection !== connections) follow(useConfigStore.getState());
      });
    }
  };

  follow(useConfigStore.getState());
  cleanup(useConfigStore.subscribe((state, before) => {
    const reconnected = state.isConnected && !before.isConnected;
    if (reconnected) connections += 1;
    if (reconnected || state.directoryScoped !== before.directoryScoped) follow(state);
  }));
  cleanup(() => read.clear());
}
