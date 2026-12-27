import { installScreenProviders } from "./screen-providers";
import { host, mount, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow, SidebarSessions } from "../../src/app/sidebar/native-source";

const ALPHA = "/work/alpha";
const BETA = "/work/beta";
const WORKTREE = "/work/alpha-wt";
const byTime = host.params.scenario === "worktree";

const row = (id: string, title: string, directory: string, updated: number, extra: Partial<SidebarSessionRow> = {}): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory, created: updated, cost: 0, ...extra,
});

function App() {
  const sessions = signal<SidebarSessions>({ entries: [
    { directory: ALPHA, items: [
      ...Array.from({ length: 8 }, (_, index) => row(`c${index + 1}`, `Chat ${index + 1}`, ALPHA, 1000 - index)),
      ...(byTime ? [] : Array.from({ length: 6 }, (_, index) => row(`k${index + 1}`, `Nested ${index + 1}`, ALPHA, 60 - index, { parentId: "c1" }))),
    ] },
    { directory: BETA, items: [row("b1", "Beta chat", BETA, 500)] },
    { directory: WORKTREE, items: [] },
  ] });
  const git = signal<GitByDirectory>({ entries: [] });
  const archived = signal<ArchivedSessions>({ entries: [] });
  const native: SidebarNative = {
    connection: signal<string | null>("http://fixture"), sessions, git, archived,
    opencodeProjects: signal<OpencodeProjects>({ loaded: true, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async (directory) => {
      if (!byTime || directory !== ALPHA) return;
      git.set({ entries: [{ directory: ALPHA, branch: "main", clean: true, worktrees: [{ path: WORKTREE, branch: "feature", head: "abc", title: "parity-checkout" }] }] });
      archived.set({ entries: [{ directory: WORKTREE, items: [row("old", "Archived task", WORKTREE, 900, { archived: 950 })] }] });
    },
    loadChildren: async () => undefined,
    checkFolders: async (directories) => directories,
    loadOpencodeProjects: async () => undefined,
  };
  useProjectsStore.setState({ projects: [{ id: "p1", path: ALPHA, label: "Alpha" }, { id: "p2", path: BETA, label: "Beta" }], activeProjectId: "p1" });
  useSessionDisplayStore.setState({ sidebarGrouping: byTime ? "time" : "project", sessionBatchSize: byTime ? 20 : 3 });

  return (
    <View class="h-[700px] w-[320px] flex-col">
      <View testID="open-nested" role="button" accessibilityLabel="open-nested" onPress={() => useSessionUIStore.setState({ currentSessionId: "k6" })}><Text>open-nested</Text></View>
      <View class="min-h-0 flex-1"><SidebarScreen testID="sb" native={native} /></View>
    </View>
  );
}

installScreenProviders(ALPHA);
mount(App);
