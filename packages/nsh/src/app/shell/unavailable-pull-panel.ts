import { effect, untracked } from "nsh";
import type { Accessor } from "nsh";

import { useSourceControlProviders } from "@/lib/source-control/providers/registry";
import { shownContextModes, zoneOfMode } from "@/lib/workspace/zones";
import { getSourceControlAuthKey, hasConnectedSourceControlAccount, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";

import { memo, snapshot, track } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";

export function closeUnavailablePullPanel(directoryKey: Accessor<string>) {
  const unavailable = useHook(() => {
    const directory = directoryKey() || undefined;
    const providers = useSourceControlProviders();
    return useSourceControlAuthStore((state) => !hasConnectedSourceControlAccount(state.entries, directory)
      && providers.some(({ id, instances }) => instances.defaultInstance !== null
        && state.entries[getSourceControlAuthKey({ provider: id, instance: instances.defaultInstance, directory })]?.hasChecked === true));
  });
  const stranded = memo(() => {
    const key = directoryKey();
    if (!key || !unavailable()) return null;
    const { contextPanelByDirectory, contextSurfaceZones } = track(useUIStore);
    const panel = contextPanelByDirectory[key];
    if (!panel || panel.tabs.some((tab) => tab.mode === "pr" && tab.targetPath)) return null;
    return shownContextModes(panel, contextSurfaceZones).has("pr") ? zoneOfMode(contextSurfaceZones, "pr") : null;
  });
  effect(() => {
    const zone = stranded();
    const key = directoryKey();
    if (zone) untracked(() => snapshot(useUIStore).closeContextZone(key, zone));
  });
}
