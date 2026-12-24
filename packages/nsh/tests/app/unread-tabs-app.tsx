import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { nodeDirectoryKey } from "@/lib/locations/location";
import { useNodesStore } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionTabsStore } from "@/stores/useSessionTabsStore";
import { useUIStore } from "@/stores/useUIStore";
import { replaceGlobalSessionStatusById } from "@/sync/global-session-status";
import { runSessionTitleGeneration } from "@/sync/session-title-generation";
import { isSessionUnread } from "@/sync/session-unread";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { AppShell } from "../../src/app/shell";
import { followViewedChat, markOpenChatViewedOnFocus } from "../../src/app/viewed-chats";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { select } from "../../src/state/bind";
import { DIRECTORY, FAILED, MACHINE, MOVED, OFFLINE, OPEN, UNREAD } from "./unread-tabs-keys";

const PROJECT = { id: "p1", path: DIRECTORY, label: "App" };

globalThis.fetch = async (input) => {
  const url = input instanceof Request ? input.url : String(input);
  if (url.includes("/api/fs/home")) return Response.json({ home: "/home/me" });
  return Response.json(url.includes("/api/config/settings") ? { projects: [PROJECT], activeProjectId: PROJECT.id } : {});
};
opencodeClient.viewSession = () => Promise.resolve();

const session = (id: string, title: string, directory: string, unread: boolean, outcome: Session["outcome"] = "succeeded"): Session => ({
  id,
  title,
  projectID: "p1",
  directory,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 2, idle: 10, viewed: unread ? 5 : 10 },
  outcome,
});

const rows = [
  session(OPEN, "Open chat", DIRECTORY, true),
  session(UNREAD, "Unread chat", DIRECTORY, true),
  session(FAILED, "Failed chat", DIRECTORY, true, "failed"),
  session(OFFLINE, "Offline chat", nodeDirectoryKey(MACHINE, DIRECTORY), false),
];

useGlobalSessionsStore.setState({
  activeSessions: rows,
  archivedSessions: [],
  entityById: new Map(rows.map((row) => [row.id, row])),
  hasLoaded: true,
});
useProjectsStore.setState({ projects: [PROJECT], activeProjectId: "p1" });
useNodesStore.setState({ nodes: new Map([[MACHINE, { id: MACHINE, name: "Studio", reach: "unreachable", projects: [] }]]) });
useDirectoryStore.setState({ currentDirectory: DIRECTORY });
useSessionUIStore.setState({ currentSessionId: OPEN, currentSessionDirectory: DIRECTORY });
useSessionTabsStore.setState({ tabIds: rows.map((row) => row.id), previewTabId: UNREAD });
useUIStore.setState({ isSidebarOpen: true, isMobile: false, sessionTabsEnabled: true, sessionTabsPerWorkspace: false });

markOpenChatViewedOnFocus();

const panelChat = signal<{ sessionId: string; directory: string } | null>(null);
const attended = signal(true);
followViewedChat(panelChat, attended);

host.on("focus", () => window.dispatchEvent(new Event("focus")));
host.on<boolean>("attended", (next) => attended.set(next));
host.on<string | null>("panel-chat", (sessionId) => panelChat.set(sessionId ? { sessionId, directory: DIRECTORY } : null));
host.on<string>("finish-turn", (sessionId) => {
  const store = useGlobalSessionsStore.getState();
  const current = store.entityById.get(sessionId);
  if (current) store.upsertSession({ ...current, time: { ...current.time, idle: (current.time.idle ?? 0) + 100 } });
});
host.on<string>("run", (sessionId) => replaceGlobalSessionStatusById(new Map([[sessionId, { status: { type: "busy" }, directory: DIRECTORY }]])));
host.on<string>("move", (sessionId) => {
  const store = useGlobalSessionsStore.getState();
  const current = store.entityById.get(sessionId);
  if (current) store.upsertSession({ ...current, directory: MOVED });
});
host.on<string>("name-moved", (sessionID) => {
  void runSessionTitleGeneration({ runtimeKey: getRuntimeKey(), directory: MOVED, sessionID }, () => new Promise<void>(() => {}));
});

const unread = select(useGlobalSessionsStore, (state) => [...state.entityById.values()].filter(isSessionUnread).map((row) => row.id).sort().join(","));
const current = select(useSessionUIStore, (state) => state.currentSessionId);
const kept = select(useSessionTabsStore, (state) => state.previewTabId ?? "none");
const panel = select(useUIStore, (state) => Object.values(state.contextPanelByDirectory).flatMap((entry) => entry.tabs.map((tab) => tab.dedupeKey)).join(","));

function UnreadTabsApp() {
  bridgePackagesUi();
  return (
  <View class="h-[800px] w-[1280px] flex-col bg-background">
    <Text>{`unread:${unread()}`}</Text>
    <Text>{`current:${current()}`}</Text>
    <Text>{`preview:${kept()}`}</Text>
    <Text>{`panel:${panel()}`}</Text>
    <View class="flex-1">
      <AppShell testID="shell" sidebar={<Text>Sidebar</Text>} center={<Text>Center</Text>} />
    </View>
  </View>
);
}

mount(UnreadTabsApp);
