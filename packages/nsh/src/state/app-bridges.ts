import { Workspace } from "openchamber-native";

import { status } from "../sources/desktop-data";
import { bridgeI18n } from "./i18n-bridge";
import { bridgeRuntimeAPIs } from "./runtime-apis-bridge";
import { bridgeSettings } from "./settings-bridge";
import { bridgeSync } from "./sync-bridge";

const sessions = await Workspace.sessions();
const projects = await Workspace.projects();
const settings = await Workspace.settings();

/**
 * Connects packages/ui's app-level state to the native data layer the app already runs: its hooks get NSH's language, packages/web's platform APIs over the route bridge, the session lists the native layer keeps per directory, and the projects packages/ui reads from the server's settings, refreshed when the native settings and project signals change. Call once, inside the app's root component so its effects live as long as the app, before a packages/ui hook runs.
 */
export function bridgePackagesUi(): void {
  bridgeI18n();
  bridgeRuntimeAPIs();
  bridgeSync({ sessions, directory: () => status().project, load: (directory) => Workspace.loadSessions(directory) });
  bridgeSettings(() => [projects(), settings()]);
}
