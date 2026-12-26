import { installScreenProviders } from "./screen-providers";
import { host, mount, signal, Text, View, windowSize } from "nsh";
import type { JSX } from "nsh";
import type { ArchivedSessions, GitByDirectory, OpencodeProjects } from "openchamber-native";

import { useFolderPresenceStore } from "@/lib/locations/folderPresence";
import type { ProjectEntry } from "@/lib/api/types";
import { opencodeClient } from "@/lib/opencode/client";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionDisplayStore } from "@/stores/useSessionDisplayStore";
import { useUIStore } from "@/stores/useUIStore";
import { useUpdateStore } from "@/stores/useUpdateStore";
import { installDesktopShell } from "../../src/host/window";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { getDeferredSafeStorage } from "@/stores/utils/safeStorage";
import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { SidebarScreen, type SidebarNative } from "../../src/app/sidebar";
import type { SidebarSessionRow, SidebarSessions } from "../../src/app/sidebar/native-source";
import { sidebarActions, type DraftOptions } from "../../src/app/sidebar/actions";
import { PROJECT_ACTIVE_SESSION_STORAGE_KEY, readActiveSessionByProject } from "../../src/app/sidebar/active-session-by-project";

const PROJECTS: ProjectEntry[] = [
  { id: "p1", path: "/work/alpha/", label: "Alpha" },
  { id: "p2", path: "/work/beta", label: "Beta" },
];

const row = (id: string, title: string, directory: string, updated: number, extra: Partial<SidebarSessionRow> = {}): SidebarSessionRow => ({
  id, title, updated, busy: false, projectId: "oc", directory, created: updated, cost: 0, ...extra,
});
const mark = (value: { kind: "btw" | "review"; originalSessionID: string }) => JSON.stringify({ openchamber: value });
const WORKTREE = "/work/alpha-wt";

const SESSIONS: SidebarSessions = {
  entries: [
    {
      directory: "/work/alpha",
      items: [
        row("a1", "Alpha root", "/work/alpha", 30),
        row("a2", "Alpha child", "/work/alpha", 20, { parentId: "a1" }),
        row("a3", "Alpha review", "/work/alpha", 25, { metadata: mark({ kind: "review", originalSessionID: "a1" }) }),
        row("a4", "Alpha aside", "/work/alpha", 40, { metadata: mark({ kind: "btw", originalSessionID: "a1" }) }),
        row("a5", "Lost folder", "/elsewhere/gone", 10),
      ],
    },
    { directory: "/work/beta", items: [row("b1", "Beta first", "/work/beta", 50)] },
  ],
};
const RELAY_DESK: ProjectEntry = { id: "path_relay", path: "/work/ui-shots/project", label: "relay-desk" };
const pinned = JSON.stringify({ openchamber: { pinned: { at: 1 } } });
const RELAY_SESSIONS = {
  directory: RELAY_DESK.path,
  items: [
    row("r1", "Retry fires after the token refresh", RELAY_DESK.path, 90, { metadata: pinned }),
    row("r2", "Keyboard shortcut for the switcher", RELAY_DESK.path, 80),
  ],
};
const LAZY: SidebarSessions = {
  entries: [{ directory: "/work/beta", items: [row("b1", "Beta first", "/work/beta", 50, { hasChildren: true })] }],
};
const MANY: SidebarSessions = {
  entries: [{
    directory: "/work/beta",
    items: ["first", "second", "third", "fourth"].map((name, index) => row(`m${index}`, `Beta ${name}`, "/work/beta", 50 - index)),
  }],
};
const CHILDREN = new Map([["b1", row("b2", "Beta child", "/work/beta", 45, { parentId: "b1" })]]);
function Button(props: { id: string; onPress: () => void }) {
  return <View testID={props.id} role="button" accessibilityLabel={props.id} onPress={props.onPress}><Text>{props.id}</Text></View>;
}

function App() {
  const topBarControls = signal<JSX.Element | null>(null);
  const log = signal<string[]>([]);
  const note = (line: string) => log.update((lines) => [...lines, line]);

  const sessions = signal<SidebarSessions>({ entries: [] });
  const git = signal<GitByDirectory>({ entries: [] });
  const archived = signal<ArchivedSessions>({ entries: [] });
  const opencodeProjects = signal<OpencodeProjects>({ loaded: false, items: [] });
  const connection = signal<string | null>("http://fixture");
  const worktreeInWork = host.params.worktreeInWork === true;
  const worktreeSessions = {
    directory: WORKTREE,
    items: [row("a6", "Worktree task", WORKTREE, 15, worktreeInWork ? { metadata: JSON.stringify({ openchamber: { work: { state: "open" } } }) } : {})],
  };
  const worktreeArchived = {
    directory: WORKTREE,
    items: [row("a7", "Archived worktree task", WORKTREE, 10, { archived: 20 })],
  };
  const worktreeGit: GitByDirectory = {
    entries: [{
      directory: "/work/alpha", branch: "main", clean: true,
      worktrees: [{ path: WORKTREE, branch: "feature", head: "abc", title: worktreeInWork ? "parity-checkout" : null }],
    }],
  };
  const native: SidebarNative = {
    connection,
    sessions, git, archived, opencodeProjects,
    selectedDirectory: () => null,
    loadPreview: async () => undefined,
    loadSessions: async (directories) => {
      if (!connection()) throw new Error("not connected");
      for (const directory of directories) {
        note(`load:sessions:${directory}`);
        const result = directory === RELAY_DESK.path ? RELAY_SESSIONS : directory === WORKTREE ? worktreeSessions : null;
        if (result) sessions.update((current) => ({ entries: [...current.entries.filter((entry) => entry.directory !== directory), result] }));
        note(`load:archived:${directory}`);
        if (directory === WORKTREE) archived.update((current) => ({
          entries: [...current.entries.filter((entry) => entry.directory !== directory), worktreeArchived],
        }));
      }
      return [];
    },
    loadGit: async (directory) => note(`load:git:${directory}`),
    loadChildren: async (parentIds) => {
      note(`load:children:${parentIds.join(",")}`);
      const children = parentIds.flatMap((id) => CHILDREN.get(id) ?? []);
      sessions.update((current) => ({
        entries: current.entries.map((entry) => ({ ...entry, items: [...entry.items, ...children.filter((child) => child.directory === entry.directory)] })),
      }));
    },
    checkFolders: async (directories) => {
      note(`check:${directories.join(",")}`);
      useFolderPresenceStore.setState({ missing: new Set(directories) });
    },
    loadOpencodeProjects: async () => note("load:opencode-projects"),
  };

  getDeferredSafeStorage().setItem(PROJECT_ACTIVE_SESSION_STORAGE_KEY, JSON.stringify({ p1: "s1", p2: "", p3: 7 }));
  useProjectsStore.setState({
    projects: [],
    activeProjectId: null,
    setActiveProjectIdOnly: (id: string) => {
      note(`store:active:${id}`);
      useProjectsStore.setState({ activeProjectId: id });
    },
    updateProjectMeta: (id, meta) => note(`store:meta:${id}:${meta.label}:${String(meta.defaultAgent)}`),
    removeProject: (id: string) => note(`store:remove:${id}`),
    reorderProjects: (from: number, to: number) => note(`store:reorder:${from}:${to}`),
  });
  useSessionUIStore.setState({
    currentSessionId: null,
    openNewSessionDraft: (options) => note(`store:draft:${options?.selectedProjectId ?? options?.directoryOverride ?? "-"}:${String(options?.preserveDirectoryOverride ?? false)}`),
    setCurrentSession: async (id: string | null) => note(`store:select:${String(id)}`),
  });
  useUIStore.setState({
    isSettingsDialogOpen: false,
    closeMainSurfaces: () => note("store:close-surfaces"),
    setWorktreesPageProjectId: (id: string | null) => note(`store:worktrees:${String(id)}`),
  });
  if (host.params.tallSections === true) {
    useSessionDisplayStore.getState().setPinLists(Array.from({ length: 24 }, (_, index) => ({
      id: `pins-${index}`, name: `Pin list ${index + 1}`,
    })));
  }

  const callbacks = {
    onNewSession: (options: DraftOptions) => note(`host:new:${options?.selectedProjectId ?? "-"}:${options?.directoryOverride ?? "-"}`),
    onProjectChange: (id: string, path: string) => note(`host:project:${id}:${path}`),
    onAddProject: () => note("host:add-project"),
    onSelectSession: (id: string) => note(`host:select:${id}`),
  };
  const actions = sidebarActions(callbacks);
  const settingsOpen = () => (useUIStore.getState().isSettingsDialogOpen ? "settings:open" : "settings:closed");
  const settings = signal(settingsOpen());
  const stored = signal("");
  useUIStore.subscribe(() => settings.set(settingsOpen()));

  return (
    <View class="h-[600px] w-[320px]">
      {host.params.desktop === true ? <ShortcutBridge /> : null}
      <Text>{`restored:${[...readActiveSessionByProject().entries()].map(([project, session]) => `${project}=${session}`).join(",")}`}</Text>
      <Text>{settings()}</Text>
      <Text>{`stored:${stored()}`}</Text>
      <Text>{`log:${log().join("|")}`}</Text>
      {worktreeInWork ? <Text>{`archives:${archived().entries.flatMap((entry) => entry.items.map((item) => item.title)).join(",")}`}</Text> : null}
      <Button id="seed" onPress={() => useProjectsStore.setState({ projects: PROJECTS })} />
      <Button id="offer-update" onPress={() => useUpdateStore.setState({ available: true, runtimeType: "desktop", info: { available: true, version: "2.4.0", currentVersion: "2.3.0" }, downloadUpdate: async () => note("update:download") })} />
      <Button id="disconnect" onPress={() => connection.set(null)} />
      <Button id="connect" onPress={() => connection.set("http://fixture")} />
      <Button id="seed-relay" onPress={() => useProjectsStore.setState({ projects: [RELAY_DESK], activeProjectId: RELAY_DESK.id })} />
      <Button id="seed-sessions" onPress={() => sessions.update((current) => ({ entries: [...SESSIONS.entries, ...current.entries.filter((entry) => entry.directory === WORKTREE)] }))} />
      <Button id="seed-lazy" onPress={() => sessions.set(LAZY)} />
      <Button id="subagent-asks" onPress={() => {
        Object.assign(opencodeClient, { getSessionUnscoped: async (id: string) => ({ id, parentID: "b1" }) });
        useGlobalBlockingRequestsStore.setState({ bySession: new Map([["b2", {
          directory: "/work/beta", permissions: [{ id: "per1", sessionID: "b2", action: "shell", resources: ["git status"], save: [] }], forms: [], pages: [],
        }]]) });
      }} />
      <Button id="subagent-answered" onPress={() => useGlobalBlockingRequestsStore.setState({ bySession: new Map() })} />
      <Button id="seed-many" onPress={() => sessions.set(MANY)} />
      <Button id="batch-3" onPress={() => useSessionDisplayStore.getState().setSessionBatchSize(3)} />
      <Button id="seed-git" onPress={() => git.set(worktreeGit)} />
      <Button id="draft" onPress={() => actions.openNewSessionDraft?.({ selectedProjectId: "p2" })} />
      <Button id="switch" onPress={() => actions.setActiveProjectIdOnly?.("p2")} />
      <Button id="save" onPress={() => actions.saveProject?.("p1", { label: "Renamed", icon: null, color: null, iconBackground: null, defaultAgent: null, defaultModel: null, defaultVariant: null })} />
      <Button id="worktree" onPress={() => actions.openWorktreeDraft?.("/work/alpha-wt", "p1")} />
      <Button id="worktrees-page" onPress={() => actions.openWorktreesPage?.("p1")} />
      <Button id="remove" onPress={() => actions.removeProject?.("p2")} />
      <Button id="persist" onPress={() => {
        actions.persistActiveSessionByProject?.(new Map([["p2", "s9"]]));
        stored.set(getDeferredSafeStorage().getItem(PROJECT_ACTIVE_SESSION_STORAGE_KEY) ?? "");
      }} />
      <View class="flex-row justify-end" style={{ width: windowSize().width / 2 }}>{() => topBarControls()}</View>
      <SidebarScreen testID="sb" native={native} listControlsSlot={host.params.topBar === true ? { show: topBarControls.set } : undefined} {...callbacks} />
    </View>
  );
}

if (host.params.desktop === true) {
  installDesktopShell({ invoke: async () => null }, { electron: { runtime: "electron", arch: "arm64", trayEnabled: false, nativeFrame: false, transparentWindow: false }, platform: "darwin" });
}
installScreenProviders("/work/alpha");
mount(App);
