import { effect, signal, untracked, type Accessor } from "nsh";

import { invalidateSettingsCache, loadDesktopSettings } from "@/lib/persistence";
import { subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { useProjectsStore } from "@/stores/useProjectsStore";

export const outboundProxySupported = signal(false);

function keepLastProjects(error: Error): void {
  console.warn(`settings read failed, keeping the last projects: ${error.message}`);
}

export function bridgeSettings<T>(changed: Accessor<T>): void {
  let bootstrap = true;
  let latest = 0;
  const runtimeRevision = signal(0);
  subscribeRuntimeEndpointChanged(() => {
    outboundProxySupported.set(false);
    runtimeRevision.update((revision) => revision + 1);
  });
  effect(() => {
    runtimeRevision();
    changed();
    const read = ++latest;
    const adoptActiveProject = bootstrap;
    bootstrap = false;
    untracked(() => {
      invalidateSettingsCache();
      void loadDesktopSettings().then((settings) => {
        if (!settings || read !== latest) return;
        outboundProxySupported.set(settings.outboundProxySupported === true);
        useProjectsStore.getState().synchronizeFromSettings(settings, { adoptActiveProject });
      }, keepLastProjects);
    });
  });
}
