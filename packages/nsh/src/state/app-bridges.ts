import { Workspace } from "openchamber-native";

import { sessions as liveSessions, status } from "../sources/desktop-data";
import { bridgeI18n } from "./i18n-bridge";
import { bridgeRuntimeAPIs } from "./runtime-apis-bridge";
import { bridgeSettings } from "./settings-bridge";
import { bridgeSync } from "./sync-bridge";
import { bridgeThemes } from "./theme-bridge";

const sessions = await Workspace.sessions();
const projects = await Workspace.projects();
const settings = await Workspace.settings();

export function bridgePackagesUi(): void {
  bridgeI18n();
  bridgeRuntimeAPIs();
  bridgeThemes();
  bridgeSync({ sessions, live: liveSessions, directory: () => status().project, load: (directory) => Workspace.loadSessions(directory) });
  bridgeSettings(() => [projects(), settings()]);
}
