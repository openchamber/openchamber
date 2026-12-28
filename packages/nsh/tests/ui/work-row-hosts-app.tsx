import "../../src/host/install";
import { computed, effect, host, keymap, mount, signal, Text, View } from "nsh";

import { useMobileSidebarRowsStore } from "@/apps/mobileSidebar/mobileSidebarState";
import type { SessionSidebarRow } from "@/components/session/sidebar/sessionSidebarRowModel";
import type { SessionNode } from "@/components/session/sidebar/types";
import { opencodeClient } from "@/lib/opencode/client";
import type { Session } from "@/lib/opencode/model";
import { applyNodeMarks, parseNodeMarks } from "@/lib/locations/nodes-store";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { getPinnedSessionKey } from "@/lib/sessionPins";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useSessionFoldersStore } from "@/stores/useSessionFoldersStore";
import { useUIStore } from "@/stores/useUIStore";

import { redirectKeyToComposer, setComposerKeyRedirect } from "../../src/app/composer/composer-key-redirect";
import { SidebarWorktreeWorkRow } from "../../src/app/sidebar/worktree-work";
import { typedKey } from "../../src/lib/typing-keys";
import { track } from "../../src/state/bind";
import { MobileSessionList } from "../../src/ui/mobile-session-list";
import { makeListProps, rowModel } from "../../src/ui/mobile-session-list.states";
import { installScreenProviders } from "../app/screen-providers";
import { Toaster } from "../../src/ui/sonner";
import { SessionProjectScroller } from "../../src/ui/session-project-scroller";
import { scrollerFixtureInput, scrollerState } from "../../src/ui/session-project-scroller.states";

const directory = "/work/app";
const node = (changed: number): SessionNode => ({
  session: { id: "ses_notes", projectID: "app", directory, title: "Meeting notes", metadata: { openchamber: { goal: { id: "goal", objective: "Write them up", status: "active", tokensUsed: changed } } }, cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: changed } },
  children: [], worktree: null,
});

const rowsAt = (changed: number, openFolder = false): SessionSidebarRow[] => [
  {
    kind: "run", key: "run", estimateSize: 32, depth: 0, laneNodes: [], blockingSessionIds: [], projectId: null, projectLabel: null, groupDirectory: "/work/app",
    renderContext: "project", expansionKey: "run:build", expanded: false, detailed: false,
    run: { key: "build", title: "Build checks", groupSlug: "build", lanes: [], fusions: [], memberIds: [], providerIDs: ["openai"], variants: [], createdAt: 1, lastActivity: changed },
  },
  { kind: "remote-session", key: "remote", estimateSize: 32, depth: 0, mixed: false, remote: { id: "ses_remote", title: "Release notes", machineName: "Studio", serverId: "server-studio", pin: null } },
  { kind: "remote-session", key: "listed", estimateSize: 32, depth: 0, mixed: false, underMachine: true, remote: { id: "ses_listed", title: "Under its machine", machineName: "Studio", serverId: "server-studio", pin: null } },
  {
    kind: "session", key: "session", estimateSize: 44, node: node(changed), depth: 0, ownsWork: false, projectId: null, ownerProjectId: null, groupDirectory: directory,
    ownerKey: null, selectionScopeKey: null, archived: false, renderContext: "project", secondaryMeta: null,
  },
  {
    kind: "folder-header", key: "folder", estimateSize: 40, scopeKey: directory, scopeDirectory: directory, ownerKey: null, displayName: "Ideas", depth: 0,
    group: { id: "main", label: "Main", branch: "main", description: null, isMain: true, worktree: null, directory, sessions: [] },
    folder: { id: "ideas", name: "Ideas", sessionIds: [], createdAt: 1 }, nodes: [], activityNodes: [], projectId: null, archived: false, collapsed: !openFolder,
    empty: false, deleteSessions: [], subFolderCount: 0, memberCount: 1, dropEnabled: false, mixed: false,
  },
  {
    kind: "group-header", key: "worktree", estimateSize: 44, depth: 0, empty: false, collapsed: true, allSessions: [node(changed).session], mixed: false, detailed: false, projectId: null, groupKey: "feature",
    group: {
      id: "feature", label: "Feature checkout", branch: "feature", description: null, isMain: false, directory: "/work/feature", sessions: [node(changed)],
      worktree: { path: "/work/feature", projectDirectory: directory, label: "Feature checkout", branch: "feature" },
    },
  },
];

const machine = (reach: string) => applyNodeMarks(parseNodeMarks([{ id: "0123456789ab", name: "Studio", serverId: "server-studio", state: "complete", reach, projects: [] }]));

const chat = (id: string, folder: string, agent: boolean): Session => ({
  ...node(1).session, id, directory: folder,
  metadata: agent ? { openchamber: { kind: "operator-child", parentID: "ses_notes" } } : undefined,
});
const others = [chat("ses_mine", "/work/feature", false), chat("ses_sibling", "/work/feature-two", true)];
const agents = [chat("ses_agent", "/work/feature", true), chat("ses_nested", "/work/feature/packages/web", true)];
const showAgents = (count: number) => useGlobalSessionsStore.setState({ activeSessions: [...others, ...agents.slice(0, count)] });
const taken = signal<string[]>([]);
const readSession = opencodeClient.getSession.bind(opencodeClient);
opencodeClient.getSession = async (id, folder, signal) => {
  if (!agents.some((agent) => agent.id === id)) return readSession(id, folder, signal);
  taken.set([...taken(), `${id}@${folder}`]);
  if (id === "ses_nested") throw new Error("offline");
  return chat(id, String(folder), false);
};

const message = signal("");
setComposerKeyRedirect({ takes: () => { message.set(`${message()}s`); return true; }, wants: () => true, shows: () => "session", add: () => undefined, replaces: () => undefined });
host.on("letter", () => redirectKeyToComposer(typedKey("s", false)));

function App() {
  showAgents(0);
  const phone = signal(false);
  const closed = signal(0);
  const change = signal(1);
  const rename = (key: string) => () => useMobileSidebarRowsStore.getState().startRename(key);
  machine("unreachable");
  effect(() => keymap.bind({ f8: () => phone.set(!phone()), f9: () => machine("online"), f7: () => change.set(change() + 1), f5: () => showAgents(1), f6: () => showAgents(2), f2: rename("run"), f3: rename("session"), f4: rename("worktree") }, { when: "always", forFocus: true, overFocused: true }));
  const input = scrollerFixtureInput(scrollerState("session-project-scroller-base"), 0, () => undefined);
  const list = makeListProps(rowsAt(1), () => undefined);
  const pinned = new Set([getPinnedSessionKey(getRuntimeKey(), directory, "ses_notes") ?? ""]);
  const model = computed(() => rowModel(rowsAt(change(), !track(useSessionFoldersStore).collapsedFolderIds.has("ideas"))));
  return (
    <View class="h-[400px] w-[320px] bg-sidebar text-foreground">
      <Text>{`open:${track(useUIStore).runOverviewKey}`}</Text>
      <Text>{`closed:${closed()}`}</Text>
      <Text>{`change:${change()}`}</Text>
      <Text>{`message:${message()}`}</Text>
      <Text>{`taken:${taken().join(",")}`}</Text>
      <If when={phone()}>
        <MobileSessionList {...list} model={{ ...list.model, rowModel: model(), emptyState: null, searchEmptyState: null }} workGroupKeys={new Set(["feature"])} closeSidebar={() => closed.set(closed() + 1)} />
      </If>
      <If when={!phone()}>
        <SessionProjectScroller testID="list" model={{ ...input.model, emptyState: null, searchEmptyState: null, groupProps: { ...input.model.groupProps, pinnedSessionIds: pinned }, rowModel: model(), isWorktreeWork: () => true, worktreeWorkRow: SidebarWorktreeWorkRow }} view={{ ...input.view, alwaysShowActions: true }} actions={input.actions} />
      </If>
      <Toaster closeLabel="Close" />
    </View>
  );
}

installScreenProviders("/work/app");
mount(App);
