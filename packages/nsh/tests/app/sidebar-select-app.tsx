import "../../src/host/install";

import { effect, keymap, mount, signal, Text, View } from "nsh";

import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionMultiSelectStore } from "@/stores/useSessionMultiSelectStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow, SidebarSessions } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { select } from "../../src/state/bind";

const DIRECTORY = "/work/beta";
const row = (id: string, title: string, updated: number, extra: Partial<SidebarSessionRow> = {}): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory: DIRECTORY, created: updated, cost: 0, ...extra,
});
const listOf = (items: SidebarSessionRow[]): SidebarSessions => ({ entries: [{ directory: DIRECTORY, items }] });
const FIRST = [row("m0", "Chat one", 50), row("c0", "Child of one", 49, { parentId: "m0" }), row("m1", "Chat two", 48), row("m2", "Chat three", 47)];

mount(() => {
  bridgePackagesUi();
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);
  const ahead = signal<string[]>([]);
  const sessions = signal(listOf(FIRST));
  const native: SidebarNative = {
    connection: () => "http://fixture",
    sessions,
    git: () => ({ entries: [] }),
    archived: () => ({ entries: [] }),
    opencodeProjects: () => ({ loaded: false, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async (directories) => useFolderPresenceStore.setState({ missing: new Set(directories) }),
    loadOpencodeProjects: async () => undefined,
    readAhead: async (id) => { ahead.update((ids) => [...ids, id]); },
  };
  useProjectsStore.setState({ projects: [{ id: "p2", path: DIRECTORY, label: "Beta" }], activeProjectId: "p2" });
  useSessionDisplayStore.setState({ sidebarGrouping: "project" });
  useUIStore.setState({
    showDeletionDialog: true,
    openContextPanelTab: (_directory, tab) => note(`panel:${tab.targetDirectory}:${tab.dedupeKey}`),
  });
  useSessionUIStore.setState({
    currentSessionId: null,
    setCurrentSession: async (id: string | null) => note(`open:${String(id)}`),
    archiveSessions: async (ids: string[]) => {
      note(`archive:${[...ids].sort().join(",")}`);
      return { archivedIds: ids, failedIds: [] };
    },
  });
  const selected = select(useSessionMultiSelectStore, (state) => [...state.selectedIds].sort().join(","));
  effect(() => keymap.bind("f6", () => useSessionMultiSelectStore.getState().enable(), { when: "always" }));
  effect(() => keymap.bind("f7", () => sessions.set(listOf([...FIRST, row("m3", "Chat four", 46)])), { when: "always" }));
  effect(() => keymap.bind("f8", () => {
    const { entityById } = useGlobalSessionsStore.getState();
    useGlobalSessionsStore.setState({ entityById: new Map([...entityById, ["x0", {
      id: "x0", title: "Unlisted child", directory: DIRECTORY, projectID: "oc", parentID: "m1", cost: 0,
      time: { created: 1, updated: 1 }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    }]]) });
    useSessionMultiSelectStore.setState({ enabled: true, selectedIds: new Set(["m1", "x0"]) });
  }, { when: "always" }));
  effect(() => keymap.bind("f9", () => useSessionUIStore.setState({ currentSessionId: "m0" }), { when: "always" }));
  return (
    <View class="h-[700px] w-[360px]">
      <Text>{`ahead:${ahead().join(",")}`}</Text>
      <Text>{`log:${log().join("|")}`}</Text>
      <Text>{`selected:${selected()}`}</Text>
      <SidebarScreen testID="sb" native={native} />
    </View>
  );
});
