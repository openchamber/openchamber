import "../../src/host/install";

import { effect, host, keymap, mount, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { editSection } from "@/components/session/sidebar/sections/sectionActions";
import { EMPTY_SIDEBAR_SECTION_FILTER } from "@/lib/sidebarSections";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow, SidebarSessions } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";

const ALPHA = "/work/alpha";
const BETA = "/work/beta";

const row = (id: string, title: string, directory: string, updated: number): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory, created: updated, cost: 0,
});

function App() {
  bridgePackagesUi();
  const sessions = signal<SidebarSessions>({ entries: [
    { directory: ALPHA, items: [row("a1", "Alpha chat", ALPHA, 1000)] },
    { directory: BETA, items: [row("b1", "Beta chat", BETA, 500)] },
  ] });
  const native: SidebarNative = {
    connection: signal<string | null>("http://fixture"),
    sessions,
    git: signal<GitByDirectory>({ entries: [] }),
    archived: signal<ArchivedSessions>({ entries: [] }),
    opencodeProjects: signal<OpencodeProjects>({ loaded: true, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async (directories) => directories,
    loadOpencodeProjects: async () => undefined,
  };
  const betaAnswers = () => sessions.update(({ entries }) => ({
    entries: entries.map((entry) => entry.directory === BETA
      ? { ...entry, items: entry.items.map((item) => ({ ...item, updated: 5000 })) } : entry),
  }));

  useProjectsStore.setState({
    projects: [{ id: "p1", path: ALPHA, label: "Alpha" }, { id: "p2", path: BETA, label: "Beta" }], activeProjectId: "p1",
  });
  useSessionDisplayStore.setState({ sidebarGrouping: "project", projectSortOrder: host.params.scenario === "recent" ? "recent" : "manual" });
  effect(() => keymap.bind("f7", betaAnswers, { when: "always" }));

  return (
    <View class="h-[700px] w-[320px] flex-col">
      <View testID="edit-section" role="button" accessibilityLabel="edit-section"
        onPress={() => editSection({ id: "draft", name: "Draft", grouping: "time", filter: EMPTY_SIDEBAR_SECTION_FILTER, hideWhenEmpty: false }, true)}>
        <Text>edit-section</Text>
      </View>
      <View class="min-h-0 flex-1">
        <SidebarScreen testID="sb" native={native} onNewSession={() => undefined} onProjectChange={() => undefined}
          onAddProject={() => undefined} onSelectSession={betaAnswers} />
      </View>
    </View>
  );
}

mount(App);
