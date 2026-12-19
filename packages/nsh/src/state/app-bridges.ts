import { effect, untracked } from "nsh";
import { Data, Machines, Workspace } from "openchamber-native";

import { syncInboxPrompts } from "../chat/pending-prompts";
import { sessions as liveSessions, status } from "../sources/desktop-data";
import { bridgeFileEvents } from "./file-events-bridge";
import { bridgeI18n } from "./i18n-bridge";
import { bridgeMachines } from "./machines-bridge";
import { bridgeSessionActions } from "./native-session-actions";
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
const inbox = await Data.inbox();
export function bridgePackagesUi(): void {
  bridgeI18n();
  bridgeRuntimeAPIs();
  bridgeThemes(themeRevision);
  const connected = () => status().state === "open";
  const runtime = bridgeSync({ sessions, live: liveSessions, directory: () => status().project, load: (directory) => Workspace.loadSessions(directory) });
  bridgeSessionActions(runtime);
  effect(() => {
    const { session, items } = inbox();
    untracked(() => syncInboxPrompts(session, items));
  });
  bridgeSettings(() => [projects(), settings()]);
  bridgeSessionMetadata(sessionMetadata);
  bridgeSessionEvents({ sessions, connected });
  bridgeFileEvents();
  bridgeMachines({ feed: machineFeed, refresh: () => Machines.refresh() });
}
