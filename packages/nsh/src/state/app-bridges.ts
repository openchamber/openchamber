import { Machines, Workspace } from "openchamber-native";

import { sessions as liveSessions, status } from "../sources/desktop-data";
import { bridgeI18n } from "./i18n-bridge";
import { bridgeMachines } from "./machines-bridge";
import { bridgeRunPromptActions } from "./native-session-actions";
import { bridgeRuntimeAPIs } from "./runtime-apis-bridge";
import { bridgeSessionEvents } from "./session-events-bridge";
import { bridgeSessionMetadata } from "./session-metadata-bridge";
import { bridgeSettings } from "./settings-bridge";
import { bridgeSync } from "./sync-bridge";
import { bridgeThemes } from "./theme-bridge";

const sessions = await Workspace.sessions();
const projects = await Workspace.projects();
const settings = await Workspace.settings();
const sessionMetadata = await Workspace.sessionMetadata();
const themeRevision = await Workspace.themeRevision();
const machineFeed = await Machines.feed();
export function bridgePackagesUi({ runPrompts = false }: { runPrompts?: boolean } = {}): void {
  bridgeI18n();
  bridgeRuntimeAPIs();
  bridgeThemes(themeRevision);
  const connected = () => status().state === "open";
  const runtime = bridgeSync({ sessions, live: liveSessions, directory: () => status().project, load: (directory) => Workspace.loadSessions(directory) });
  if (runPrompts) bridgeRunPromptActions(runtime);
  bridgeSettings(() => [projects(), settings()]);
  bridgeSessionMetadata(sessionMetadata);
  bridgeSessionEvents({ sessions, connected });
  bridgeMachines({ feed: machineFeed, refresh: () => Machines.refresh() });
}
