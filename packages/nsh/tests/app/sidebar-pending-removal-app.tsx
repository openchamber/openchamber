import "../../src/host/install";

import { effect, keymap, mount, signal, Text, View } from "nsh";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { whileRowsHidden } from "@/sync/session-optimistic-edits";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow } from "../../src/app/sidebar/native-source";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { installEmptySync } from "./empty-sync";

const DIRECTORY = "/work/beta";
const row = (id: string, title: string, updated: number): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory: DIRECTORY, created: updated, cost: 0,
});
const ROWS = [row("m0", "Chat one", 50), row("m1", "Chat two", 48), row("m2", "Chat three", 47)];
const listOf = (items: SidebarSessionRow[]) => ({ entries: [{ directory: DIRECTORY, items }] });
const record = ({ id, title, updated }: SidebarSessionRow, archived?: number): Session => ({
  id, title, directory: DIRECTORY, projectID: "oc", cost: 0, time: { created: updated, updated, archived },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});

mount(() => {
  bridgePackagesUi();
  installEmptySync(DIRECTORY);
  const sessions = signal(listOf(ROWS));
  const archived = signal<{ entries: { directory: string; items: SidebarSessionRow[] }[] }>({ entries: [] });
  const opencodeProjects = signal({ loaded: false, items: [] });
  const git = signal({ entries: [] });
  const answers = signal(0);
  const native: SidebarNative = {
    connection: () => "http://fixture",
    sessions, git, archived, opencodeProjects,
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async (directories) => directories,
    loadOpencodeProjects: async () => undefined,
  };
  useProjectsStore.setState({ projects: [{ id: "p2", path: DIRECTORY, label: "Beta" }], activeProjectId: "p2" });
  useSessionDisplayStore.setState({ sidebarGrouping: "project" });
  useGlobalSessionsStore.getState().applySnapshot(ROWS.map((entry) => record(entry)), []);

  let answer = (_archivedIds: string[]) => {};
  const request = (ids: string[]) => {
    void whileRowsHidden(ids, () => new Promise<void>((resolve) => {
      answer = (archivedIds) => {
        for (const entry of ROWS) if (archivedIds.includes(entry.id)) useGlobalSessionsStore.getState().upsertSession(record(entry, 60));
        resolve();
      };
    })).then(() => answers.update((count) => count + 1));
  };
  const bind = (key: string, run: () => void) => effect(() => keymap.bind(key, run, { when: "always" }));
  bind("f2", () => request(["m0"]));
  bind("f3", () => request(["m0", "m1"]));
  bind("f4", () => answer([]));
  bind("f6", () => answer(["m0"]));
  bind("f7", () => sessions.set(listOf(ROWS.slice(1))));
  bind("f8", () => sessions.set(listOf(ROWS)));
  return (
    <View class="h-[700px] w-[360px]">
      <Text>{`answers:${answers()}`}</Text>
      <SidebarScreen testID="sb" native={native} />
    </View>
  );
});
