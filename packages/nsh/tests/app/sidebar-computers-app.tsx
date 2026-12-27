import "../../src/host/install";

import { mount, signal, Text, View } from "nsh";

import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";

import { MachineWorkHost } from "../../src/app/shell/machine-work-host";
import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow } from "../../src/app/sidebar/native-source";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { installEmptySync } from "./empty-sync";

const NODE = "abcdef012345";
const REMOTE = `/nodes/${NODE}/srv/gamma`;

const row = (id: string, title: string, directory: string, updated: number): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory, created: updated, cost: 0,
});
const SESSIONS = {
  entries: [
    { directory: "/work/alpha", items: [row("a1", "Alpha root", "/work/alpha", 30)] },
    { directory: REMOTE, items: [row("g1", "Gamma task", REMOTE, 40)] },
  ],
};

useProjectsStore.setState({ projects: [{ id: "p1", path: "/work/alpha", label: "Alpha" }], activeProjectId: null });
useNodesStore.getState().applyMarks(parseNodeMarks([{
  id: NODE, name: "Build server", hubName: "Laptop", state: "complete", reach: "online",
  projects: [{ directory: REMOTE, path: "/srv/gamma", name: "Gamma" }],
}]) ?? []);

const asked = signal<string[]>([]);
const ask = (kind: string, directories: readonly string[]) => asked.update((current) => [...current, ...directories.map((directory) => `${kind}:${directory}`)]);
const connection = signal<string | null>("http://fixture");
const sessions = signal(SESSIONS);
const git = signal({ entries: [] });
const archived = signal({ entries: [] });
const opencodeProjects = signal({ loaded: true, items: [] });
const native: SidebarNative = {
  connection, sessions, git, archived, opencodeProjects,
  selectedDirectory: () => null,
  loadPreview: async () => undefined,
  loadSessions: async (directories) => { ask("sessions", directories); return []; },
  loadGit: async (directory) => ask("git", [directory]),
  loadChildren: async () => undefined,
  checkFolders: async (directories) => { ask("folders", directories); useFolderPresenceStore.setState({ missing: new Set(directories) }); },
  loadOpencodeProjects: async () => undefined,
};
const display = () => useSessionDisplayStore.getState();

function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

bridgeI18n();
bridgeRuntimeAPIs();
installEmptySync("/work/alpha");
mount(() => (
  <View class="h-[700px] w-[320px]">
    <Text>{`asked:${asked().join("|")}`}</Text>
    <Button id="split" onPress={() => display().setSplitByComputer(true)} />
    <Button id="hide" onPress={() => display().setShowOtherMachines(false)} />
    <Button id="show" onPress={() => display().setShowOtherMachines(true)} />
    <Button id="unpair" onPress={() => useNodesStore.getState().applyMarks([])} />
    <SidebarScreen testID="sb" native={native} />
    <MachineWorkHost testID="work" />
  </View>
));
