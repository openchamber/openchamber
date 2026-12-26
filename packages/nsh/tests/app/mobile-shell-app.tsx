import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { effect, keymap, mount, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { openDeepLinkUrl } from "@/apps/deepLinkNavigation";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { useReceivedPagesStore } from "@/components/chat/sharePages/received/receivedPagesStore";
import type { ProjectEntry } from "@/lib/api/types";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { delay } from "@/lib/timing/delay";
import { useUIStore } from "@/stores/useUIStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileShellView } from "../../src/app/mobile-shell/MobileShellView";
import { syncOpenSession } from "../../src/app/mobile-shell/session-sync";
import type { SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow, SidebarSessions } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";

installScreenProviders("/work/alpha");
const PROJECTS: ProjectEntry[] = [
  { id: "p1", path: "/work/alpha", label: "Alpha" },
  { id: "p2", path: "/work/beta", label: "" },
];

const row = (id: string, title: string, directory: string, updated: number): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory, created: updated, cost: 0,
});

const SESSIONS: SidebarSessions = {
  entries: [
    { directory: "/work/alpha", items: [row("a1", "Alpha root", "/work/alpha", 30)] },
    { directory: "/work/beta", items: [row("b1", "Beta first", "/work/beta", 50)] },
  ],
};

const grown = (count: number): SidebarSessions => ({
  entries: SESSIONS.entries.map((entry) => ({ ...entry, items: [...entry.items, row(`new${count}`, `Added ${count}`, entry.directory, 10)] })),
});

const session = (id: string, title: string, directory: string) => ({ id, title, directory, time: { created: 1, updated: 1 } });

const waitingPage: ReturnType<typeof useReceivedPagesStore.getState>["waitingForAnswer"][number] = {
  receivedId: "p1", shareId: "p1", host: "pages.example.org", status: "open", kind: "ui", wantsAnswer: true, expiresAt: null, attemptsLeft: null,
  opened: true, title: "Quarterly budget", answer: null, via: "account", sender: { label: "Camille", contact: "confirmed" }, createdAt: 1,
};

function App() {
  bridgePackagesUi();
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);

  const sessions = signal<SidebarSessions>({ entries: [] });
  const git = signal<GitByDirectory>({ entries: [] });
  const archived = signal<ArchivedSessions>({ entries: [] });
  const opencodeProjects = signal<OpencodeProjects>({ loaded: false, items: [] });
  let added = 0;
  effect(() => keymap.bind({ f7: () => { added += 1; sessions.set(grown(added)); } }, { when: "always", forFocus: true, overFocused: true }));
  const native: SidebarNative = {
    connection: () => "fixture",
    sessions, git, archived, opencodeProjects,
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async (directories) => useFolderPresenceStore.setState({ missing: new Set(directories) }),
    loadOpencodeProjects: async () => undefined,
  };

  // SAFETY: the shell reads only id, title and directory of a session; the rest of Session stays out of the fixture.
  useGlobalSessionsStore.getState().applySnapshot([session("a1", "Alpha root", "/work/alpha"), session("b1", "Beta first", "/work/beta")] as never, []);
  useProjectsStore.setState({
    projects: PROJECTS,
    activeProjectId: "p1",
    reorderProjects: (from: number, to: number) => note(`store:reorder:${from}:${to}`),
    setActiveProjectIdOnly: (id: string) => useProjectsStore.setState({ activeProjectId: id }),
  });
  useSessionUIStore.setState({
    currentSessionId: "a1",
    newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, open: false },
    openNewSessionDraft: (options) => note(`store:draft:${options?.selectedProjectId ?? options?.directoryOverride ?? "-"}`),
    setCurrentSession: async (id: string | null) => {
      note(`store:select:${String(id)}`);
      useSessionUIStore.setState({ currentSessionId: id });
    },
  });
  syncOpenSession({ nativeSession: () => "a1", nativeDirectory: () => "/work/alpha", openNative: (id) => note(`host:open:${id}`) });
  useUIStore.setState({
    isSettingsDialogOpen: false,
    isMobile: false,
    closeMainSurfaces: () => undefined,
    setMobileWorkspaceTabOrder: (order) => note(`store:tabs:${order.join(",")}`),
  });

  const flags = signal("");
  const readFlags = () => {
    const ui = useUIStore.getState();
    return `settings:${ui.isSettingsDialogOpen ? "open" : "closed"}|mobile:${String(ui.isMobile)}`;
  };
  flags.set(readFlags());
  useUIStore.subscribe(() => flags.set(readFlags()));

  return (
    <View class="h-[700px] w-[390px]">
      <Text>{`log:${log().join("|")}`}</Text>
      <Text>{flags()}</Text>
      <View testID="open-settings" role="button" accessibilityLabel="open-settings" onPress={() => useUIStore.getState().setSettingsDialogOpen(true)}><Text>open-settings</Text></View>
      <View testID="offer-update" role="button" accessibilityLabel="offer-update" onPress={() => useUpdateStore.setState({ available: true, runtimeType: "web" })}><Text>offer-update</Text></View>
      <View testID="change-later" role="button" accessibilityLabel="change-later" onPress={() => {
        void delay(5000).then(() => useUpdateStore.setState({ available: true, runtimeType: "web" }));
        void delay(10_000).then(() => useUIStore.getState().setRunOverviewKey("run"));
      }}><Text>change-later</Text></View>
      <View testID="seed-sessions" role="button" accessibilityLabel="seed-sessions" onPress={() => sessions.set(SESSIONS)}><Text>seed-sessions</Text></View>
      <View testID="page-waits" role="button" accessibilityLabel="page-waits" onPress={() => useReceivedPagesStore.setState({ pages: [waitingPage], waitingForAnswer: [waitingPage] })}><Text>page-waits</Text></View>
      <View testID="page-answered" role="button" accessibilityLabel="page-answered" onPress={() => useReceivedPagesStore.setState({ waitingForAnswer: [] })}><Text>page-answered</Text></View>
      <View testID="pages-link-soon" role="button" accessibilityLabel="pages-link-soon" onPress={() => {
        useReceivedPagesStore.setState({ pages: [waitingPage], waitingForAnswer: [waitingPage] });
        useUIStore.getState().setSettingsDialogOpen(true);
        void delay(1000).then(() => openDeepLinkUrl("openchamber://pages"));
      }}><Text>pages-link-soon</Text></View>
      <MobileShellView
        testID="ms"
        native={native}
        sessionId="a1"
        directory="/work/alpha"
        onSelectSession={(id) => note(`host:select:${id}`)}
        onNewSession={(options) => note(`host:new:${options?.directoryOverride ?? options?.selectedProjectId ?? "-"}`)}
        onProjectChange={(id, path) => note(`host:project:${id}:${path}`)}
        renderUpdate={() => <Text testID="update-page">update page</Text>}
        center={() => <Text testID="center">center</Text>}
      />
    </View>
  );
}

mount(App);
