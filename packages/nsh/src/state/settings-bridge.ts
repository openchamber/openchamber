import { effect, untracked, type Accessor } from "nsh";

import { invalidateSettingsCache, loadDesktopSettings } from "@/lib/persistence";
import { useProjectsStore } from "@/stores/useProjectsStore";

/**
 * In the browser packages/ui hands read settings to useProjectsStore through a window event (`openchamber:settings-synced`), which NSH has no window for. This does what that listener does: packages/ui's own settings read, whose request the route bridge carries, goes to `synchronizeFromSettings`, at start (adopting the active project, as the bootstrap read does) and again each time `changed` changes, which the app ties to the native layer's settings and project signals that the server's control stream refreshes.
 */
// A failed read is not an empty project list: the store keeps what the last read gave, and the next change of the native signals reads again.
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
