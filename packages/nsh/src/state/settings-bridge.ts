import { effect, untracked, type Accessor } from "nsh";

import { invalidateSettingsCache, loadDesktopSettings } from "@/lib/persistence";
import { useProjectsStore } from "@/stores/useProjectsStore";

function keepLastProjects(error: Error): void {
  console.warn(`settings read failed, keeping the last projects: ${error.message}`);
}

export function bridgeSettings<T>(changed: Accessor<T>): void {
  let bootstrap = true;
  let latest = 0;
  effect(() => {
    changed();
    const read = ++latest;
    const adoptActiveProject = bootstrap;
    bootstrap = false;
    untracked(() => {
      invalidateSettingsCache();
      void loadDesktopSettings().then((settings) => {
        if (settings && read === latest) useProjectsStore.getState().synchronizeFromSettings(settings, { adoptActiveProject });
      }, keepLastProjects);
    });
  });
}
