import { effect, untracked } from "nsh";

import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { refreshTrackers } from "@/stores/useTrackerAuthStore";

export function refreshIntegrationRegistries(connection: () => number | string | null): void {
  effect(() => {
    if (connection() === null) return;
    untracked(() => {
      const apis = getRegisteredRuntimeAPIs();
      if (apis?.sourceControl) {
        void useSourceControlProviderRegistry.getState().refresh(apis.sourceControl);
        void useSourceControlAuthStore.getState().refreshAll(apis.sourceControl, { force: true });
      }
      if (apis?.trackers) void refreshTrackers(apis.trackers);
    });
  });
}
