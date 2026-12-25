import "../../src/host/install";
import { installScreenProviders } from "./screen-providers";

import { effect, host, mount, signal, Text, View } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { ensureChatsRootDirectory } from "@/lib/chatDirectories";
import { FS_HOME_ROUTE } from "@/lib/filesystemHomeInfo";
import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionFoldersStore, type SessionFolder } from "@/stores/useSessionFoldersStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessions } from "../../src/app/sidebar/native-source";
import { status } from "../../src/sources/desktop-data";
import { readFilesystemHome } from "../../src/sources/filesystem-home";
import { bridgePackagesUi } from "../../src/state/app-bridges";
import { select } from "../../src/state/bind";

const ALPHA = "/work/alpha";
const BETA = "/work/beta";
const CHATS = "/home/me/.config/openchamber/chats";
const CHAT = `${CHATS}/one`;

installScreenProviders(ALPHA);
Object.assign(globalThis, {
  fetch: async (request: RequestInfo | URL) => {
    if (!String(request instanceof Request ? request.url : request).includes(FS_HOME_ROUTE)) throw new Error("offline");
    return Response.json({ home: "/home/me", chatsRoot: CHATS });
  },
});

const session = (id: string, title: string, directory: string, archived?: number): Session => ({
  id, projectID: "oc", directory, title, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: archived ? { created: 1, updated: 1, archived } : { created: 1, updated: 1 },
});
const ACTIVE = [session("a", "Alpha task", ALPHA), session("b", "Beta task", BETA), session("c", "Plain chat", CHAT)];
const ARCHIVED = [session("old", "Old task", ALPHA, 2)];
const folder = (id: string, name: string, sessionIds: string[]): SessionFolder => ({ id, name, sessionIds, createdAt: 1, parentId: null });
const param = (name: string): string[] => String(host.params[name] ?? "").split(",").filter(Boolean);

await Promise.all([readFilesystemHome(status().server), ensureChatsRootDirectory()]);

mount(() => {
  bridgePackagesUi();
  const failed = new Set(param("failed"));
  const sessions = signal<SidebarSessions>({ entries: [] });
  const native: SidebarNative = {
    connection: () => "fixture",
    sessions,
    git: signal<GitByDirectory>({ entries: [] }),
    archived: signal<ArchivedSessions>({ entries: [] }),
    opencodeProjects: signal<OpencodeProjects>({ loaded: false, items: [] }),
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async (directories) => {
      const read = directories.filter((directory) => !failed.has(directory));
      sessions.update(({ entries }) => ({
        entries: [...entries.filter((entry) => !read.includes(entry.directory)), ...read.map((directory) => ({
          directory,
          items: ACTIVE.filter((entry) => entry.directory === directory)
            .map((entry) => ({ id: entry.id, title: entry.title ?? "", updated: 1, busy: false, projectId: "oc", directory, created: 1, cost: 0 })),
        }))],
      }));
      return directories.filter((directory) => failed.has(directory));
    },
    loadGit: async () => undefined,
    loadChildren: async () => undefined,
    checkFolders: async () => [],
    loadOpencodeProjects: async () => undefined,
  };
  useProjectsStore.setState({ projects: [{ id: "alpha", path: ALPHA, label: "Alpha" }, { id: "beta", path: BETA, label: "Beta" }], activeProjectId: "alpha" });
  useSessionUIStore.setState({ worktreeDiscoveryByProject: new Map([[ALPHA, host.params.worktrees === "error" ? "error" : "ready"], [BETA, "ready"]]) });
  useSessionFoldersStore.setState({
    foldersMap: {
      [ALPHA]: [folder("alpha-now", "Alpha now", ["a"]), folder("alpha-later", "Alpha later", [])],
      [CHATS]: [folder("chats-now", "Chats now", ["c"]), folder("chats-later", "Chats later", [])],
    },
  });
  useGlobalSessionsStore.getState().applySnapshot(ACTIVE, ARCHIVED);
  if (host.params.list !== "ready") useGlobalSessionsStore.setState({ status: "error" });
  effect(() => () => useGlobalSessionsStore.getState().resetForRuntimeSwitch());

  const folders = select(useSessionFoldersStore, (state) => state.foldersMap);
  const filed = () => Object.values(folders()).flat().filter(({ sessionIds }) => sessionIds.length > 0)
    .map(({ name, sessionIds }) => `${name}=${sessionIds.join("+")}`).sort().join("|");
  const readWhilePressed = (status: "loading" | "ready") => () => {
    if (host.params.refresh === "on-press") useGlobalSessionsStore.setState({ status });
  };
  return (
    <View class="h-[800px] w-[320px] flex-col" onTouchStart={readWhilePressed("loading")} onTouchEnd={readWhilePressed("ready")}>
      <Text>{() => `filed:${filed()}`}</Text>
      <View class="min-h-0 flex-1"><SidebarScreen testID="sb" native={native} /></View>
    </View>
  );
});
