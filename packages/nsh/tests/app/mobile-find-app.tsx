import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import { focusSidebarSection } from "@/components/session/sidebar/sections/sectionActions";
import type { ProjectEntry } from "@/lib/api/types";
import { MATCH_END, MATCH_START } from "@/lib/messageSearch";
import { useConfigStore } from "@/stores/useConfigStore";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileShellView } from "../../src/app/mobile-shell/MobileShellView";
import type { SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow, SidebarSessions } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { select } from "../../src/state/bind";

const ALPHA = "/work/alpha";
const PROJECTS: ProjectEntry[] = [{ id: "p1", path: ALPHA, label: "Alpha" }];
const TITLES = Array.from({ length: 12 }, (_, index) => `Chat ${String(index + 1).padStart(2, "0")}`);

const row = (id: string, title: string, updated: number): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory: ALPHA, created: updated, cost: 0,
});
const ROWS = [...TITLES.map((title, index) => row(`c${index + 1}`, title, 100 - index)), row("f1", "Filed chat", 200), row("m1", "Parser notes", 150)];
const SESSIONS: SidebarSessions = { entries: [{ directory: ALPHA, items: ROWS }] };

const failing = signal(false);
const hit = {
  sessionId: "m1", sessionTitle: "Parser notes", directory: ALPHA, messageId: "msg1", role: "user", createdAt: 1, matchCount: 3,
  snippet: `${"lead ".repeat(8)}${MATCH_START}needle${MATCH_END} tail`,
};
globalThis.fetch = async (input) => {
  const url = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid");
  if (url.pathname.startsWith("/api/openchamber/message-search")) {
    if (failing()) return new Response("{}", { status: 500 });
    const hits = url.searchParams.get("lifecycle") === "archived" ? [] : [hit];
    return new Response(JSON.stringify({ status: "ok", hits, next: null, index: null }), { status: 200 });
  }
  return new Response("{}", { status: 404 });
};

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

function App() {
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);
  const sessions = signal<SidebarSessions>({ entries: [] });
  const native: SidebarNative = {
    connection: () => "fixture",
    sessions,
    git: signal<GitByDirectory>({ entries: [] }),
    archived: signal<ArchivedSessions>({ entries: [] }),
    opencodeProjects: signal<OpencodeProjects>({ loaded: false, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async (directories) => useFolderPresenceStore.setState({ missing: new Set(directories) }),
    loadOpencodeProjects: async () => undefined,
  };
  const held = ROWS.map(({ id, title, updated }) => ({ id, title, directory: ALPHA, time: { created: updated, updated } }));
  // SAFETY: the sheet reads only id, title, directory and time of a session; the rest of Session stays out of the fixture.
  useGlobalSessionsStore.getState().applySnapshot(held as never, []);
  // The open sheet covers the buttons, so a step meant for an open sheet runs on its first refresh.
  let onOpen: (() => void) | null = null;
  const refreshed = () => {
    note("refresh");
    const step = onOpen;
    onOpen = null;
    if (step) queueMicrotask(step);
  };
  const reconnect = () => {
    useConfigStore.setState({ connectionPhase: "reconnecting" });
    requestAnimationFrame(() => useConfigStore.setState({ connectionPhase: "connected" }));
  };
  useGlobalSessionsStore.setState({
    loadSessions: async () => { refreshed(); return { activeSessions: [], archivedSessions: [] }; },
    refreshSessionHead: async () => refreshed(),
  });
  const armed = select(useMobileSidebarRowsStore, (state) => state.armedKey);
  useProjectsStore.setState({ projects: PROJECTS, activeProjectId: "p1", setActiveProjectIdOnly: () => undefined });
  useSessionFoldersStore.setState({ foldersMap: { [ALPHA]: [{ id: "folder1", name: "Later", sessionIds: ["f1"], createdAt: 1 }] }, collapsedFolderIds: new Set() });
  useUIStore.setState({ closeMainSurfaces: () => undefined, messageSearchEnabled: true });
  useSessionUIStore.setState({
    currentSessionId: null,
    setCurrentSession: async (id: string | null) => {
      note(`select:${String(id)}`);
      useSessionUIStore.setState({ currentSessionId: id });
    },
  });
  return (
    <View class="h-[1400px] w-[390px]">
      <Text>{`log:${log().join("|")}`}</Text>
      <Text>{`armed:${armed() ?? "none"}`}</Text>
      <Button id="arm-on-open" onPress={() => { onOpen = () => useMobileSidebarRowsStore.getState().arm("row"); }} />
      <Button id="reconnect-on-open" onPress={() => { onOpen = reconnect; }} />
      <Button id="reconnect" onPress={reconnect} />
      <Button id="seed" onPress={() => sessions.set(SESSIONS)} />
      <Button id="fail" onPress={() => failing.set(true)} />
      <Button id="focus" onPress={() => focusSidebarSection("attention")} />
      <MobileShellView testID="ms" native={native} sessionId={null} directory={ALPHA}
        onSelectSession={() => undefined} center={() => <Text testID="center">center</Text>} />
    </View>
  );
}

mount(() => {
  bridgePackagesUi();
  return <App />;
});
