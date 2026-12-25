import { effect, untracked } from "nsh";

import { useSourceControlProviderSync } from "@/hooks/useSourceControlProviderSync";
import { useTrackerProviderSync } from "@/hooks/useTrackerProviderSync";
import { getRegisteredRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { refreshTrackers } from "@/stores/useTrackerAuthStore";

import { useHook } from "../../state/hooks/use-hook";

export function followIntegrationProviders(): void {
  const apis = getRegisteredRuntimeAPIs();
  if (!apis) return;
  useHook(() => useSourceControlProviderSync(apis.sourceControl));
  useHook(() => useTrackerProviderSync(apis.trackers));
}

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
