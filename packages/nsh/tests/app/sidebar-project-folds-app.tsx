import "../../src/host/install";

import { host, mount, signal, Text, View } from "nsh";

import { createProjectIdFromPath } from "@/lib/projectId";
import { shortcutRegistry } from "@/lib/shortcuts/registry";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow } from "../../src/app/sidebar/native-source";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { installEmptySync } from "./empty-sync";

type SavedProject = { id: string; path: string; label: string; sidebarCollapsed?: boolean };
const idOf = (name: string) => createProjectIdFromPath(`/work/${name}`);
const listOf = (folded: string[]): SavedProject[] => ["alpha", "beta"].map((name) => ({
  id: idOf(name), path: `/work/${name}`, label: name, sidebarCollapsed: folded.includes(name),
}));
const foldedOf = (projects: readonly SavedProject[]) => projects.filter((project) => project.sidebarCollapsed).map(({ label }) => label).join(",");

const writes = signal<string[]>([]);
globalThis.fetch = async (input, init) => {
  const path = new URL(input instanceof Request ? input.url : String(input), "http://test.invalid").pathname;
  if (path !== "/api/config/settings") return Response.json({});
  const sent: { projects?: SavedProject[] } = JSON.parse(String(init?.body ?? "{}"));
  const { projects } = sent;
  if (!projects) return new Promise<Response>(() => undefined);
  writes.update((lines) => [...lines, foldedOf(projects)]);
  return Response.json(sent);
};

// This device still remembers alpha folded; the server's list says beta.
const known = host.params.known !== "false";
if (known) getDeferredSafeStorage().setItem("oc.sessions.projectCollapse", JSON.stringify([idOf("alpha")]));
useProjectsStore.setState({ projects: known ? listOf([]) : [], activeProjectId: known ? idOf("alpha") : null, hasServerSnapshot: false });
useSessionDisplayStore.setState({ sidebarGrouping: "project" });

const chat = (name: string): SidebarSessionRow => ({
  id: name, title: `Chat in ${name}`, updated: 1, busy: false, projectId: "oc", directory: `/work/${name}`, created: 1, cost: 0,
});
const native: SidebarNative = {
  connection: () => "http://fixture",
  sessions: () => ({ entries: ["alpha", "beta"].map((name) => ({ directory: `/work/${name}`, items: [chat(name)] })) }),
  git: () => ({ entries: [] }),
  archived: () => ({ entries: [] }),
  opencodeProjects: () => ({ loaded: false, items: [] }),
  selectedDirectory: () => null,
  loadPreview: async () => undefined,
  loadSessions: async () => [],
  loadGit: async () => undefined,
  loadChildren: async () => undefined,
  checkFolders: async () => undefined,
  loadOpencodeProjects: async () => undefined,
};

const arrive = () => useProjectsStore.getState().synchronizeFromSettings({ projects: listOf(["beta"]), activeProjectId: idOf("alpha") });

bridgeI18n();
bridgeRuntimeAPIs();
installEmptySync("/work/alpha");
mount(() => (
  <View class="h-[700px] w-[360px]">
    <View testID="settings-arrive" onPress={arrive} style={{ width: 20, height: 20 }} />
    <View testID="collapse-all" onPress={() => void shortcutRegistry.invoke("collapse_sessions_all")} style={{ width: 20, height: 20 }} />
    <Text>{`writes:${writes().join("|")}`}</Text>
    <Text>{`count:${writes().length}`}</Text>
    <SidebarScreen testID="sb" native={native} />
  </View>
));
