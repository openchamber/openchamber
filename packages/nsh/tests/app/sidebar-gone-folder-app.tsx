import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { mount, platform, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { ensureChatsRootDirectory } from "@/lib/chatDirectories";
import { FS_HOME_ROUTE } from "@/lib/filesystemHomeInfo";
import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import { parseNodeMarks, useNodesStore } from "@/lib/locations/nodes-store";
import { opencodeClient } from "@/lib/opencode/client";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { MobileShellView } from "../../src/app/mobile-shell/MobileShellView";
import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessions } from "../../src/app/sidebar/native-source";
import { status } from "../../src/sources/desktop-data";
import { readFilesystemHome } from "../../src/sources/filesystem-home";
import { bridgePackagesUi } from "../../src/state/app-bridges";

const KEPT = "/work/kept";
const LOST = "/work/lost";
const LOST_PART = `${KEPT}/removed-part`;
const ELSEWHERE = "/elsewhere/removed";
const CHATS = "/home/me/.config/openchamber/chats";
const PLAIN = `${CHATS}/one`;
const NODE = "abcdef012345";
const REMOTE = `/nodes/${NODE}/srv/gamma`;
const REMOTE_PART = `${REMOTE}/removed-part`;

installScreenProviders(KEPT);
Object.assign(globalThis, {
  fetch: async (request: RequestInfo | URL) => {
    if (!String(request instanceof Request ? request.url : request).includes(FS_HOME_ROUTE)) throw new Error("offline");
    return Response.json({ home: "/home/me", chatsRoot: CHATS });
  },
});
await Promise.all([readFilesystemHome(status().server), ensureChatsRootDirectory()]);
useNodesStore.getState().applyMarks(parseNodeMarks([{
  id: NODE, name: "Build server", hubName: "Laptop", state: "complete", reach: "online",
  projects: [{ directory: REMOTE, path: "/srv/gamma", name: "Gamma" }],
}]) ?? []);
opencodeClient.getDirectoryAvailability = async (directory) => (directory === LOST ? "missing" : "available");

const chat = (id: string, title: string, directory: string) => ({ id, title, updated: 1, busy: false, projectId: "oc", directory, created: 1, cost: 0 });

mount(() => {
  bridgePackagesUi();
  const native: SidebarNative = {
    connection: () => "fixture",
    sessions: signal<SidebarSessions>({ entries: [
      { directory: KEPT, items: [chat("kept", "Chat with a folder", KEPT), chat("part", "Chat of a removed part", LOST_PART), chat("out", "Chat from elsewhere", ELSEWHERE)] },
      { directory: LOST, items: [chat("lost", "Chat of a lost project", LOST)] },
      { directory: PLAIN, items: [chat("plain", "Plain removed chat", PLAIN)] },
      { directory: REMOTE_PART, items: [chat("remote", "Chat on the server", REMOTE_PART)] },
    ] }),
    git: signal<GitByDirectory>({ entries: [] }),
    archived: signal<ArchivedSessions>({ entries: [] }),
    opencodeProjects: signal<OpencodeProjects>({ loaded: false, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async () => [],
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async () => undefined,
    loadOpencodeProjects: async () => undefined,
  };
  useProjectsStore.setState({ projects: [{ id: "kept", path: KEPT, label: "Kept project" }, { id: "lost", path: LOST, label: "Lost project" }], activeProjectId: "kept" });
  useSessionDisplayStore.setState({ sidebarGrouping: "project" });
  useSessionUIStore.setState({ currentSessionId: "part" });
  const remove = () => useFolderPresenceStore.setState({ missing: new Set([LOST, LOST_PART, ELSEWHERE, PLAIN, REMOTE_PART]) });
  const phone = platform.os === "ios";
  return (
    <View class={phone ? "h-[800px] w-[390px]" : "h-[700px] w-[320px]"}>
      <View testID="remove" role="button" accessibilityLabel="remove" onPress={remove}><Text>remove</Text></View>
      {phone
        ? <MobileShellView testID="ms" native={native} sessionId="part" directory={KEPT} onSelectSession={() => undefined}
          onNewSession={() => undefined} onProjectChange={() => undefined} renderUpdate={() => null} center={() => <Text>center</Text>} />
        : <SidebarScreen testID="sb" native={native} />}
    </View>
  );
});
