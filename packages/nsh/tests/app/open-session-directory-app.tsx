import { installScreenProviders } from "./screen-providers";
import { mount, signal, Text, View } from "nsh";

import type { SessionNode } from "@/components/session/sidebar/types";
import { confirmChatRoots } from "@/lib/chatDirectoryRoots";
import type { Session } from "@/lib/opencode/model";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { followSubchatDirectory, openSessionDirectory } from "../../src/app/open-session-directory";
import { sidebarRowBindings } from "../../src/app/sidebar/row-bindings";
import { select } from "../../src/state/bind";
import { Button } from "../../src/ui/button";

const PROJECT = "/work/app";
const WORKTREE = "/trees/app-fix";
const CHATS = [
  { id: "main", directory: PROJECT },
  { id: "inside", directory: `${PROJECT}/docs`, parentID: "main" },
  { id: "outside", directory: "/elsewhere/notes", parentID: "main" },
  { id: "nested", directory: "/elsewhere/deeper", parentID: "outside" },
  { id: "worktree", directory: WORKTREE, parentID: "main" },
  { id: "alone", directory: "/elsewhere/alone" },
];

installScreenProviders(PROJECT);
confirmChatRoots(getRuntimeKey(), { configured: "/chats", legacy: "/chats", canonicalConfigured: "/chats", canonicalLegacy: "/chats" });
useProjectsStore.setState({ projects: [{ id: "p1", path: PROJECT, label: "App" }], activeProjectId: "p1", hasServerSnapshot: true });

const sessions = CHATS.map((chat): Session => ({
  ...chat, title: chat.id, projectID: "app", time: { created: 1, updated: 1 },
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
}));
const nodeOf = (session: Session): SessionNode => ({
  session, worktree: null, children: sessions.filter((child) => child.parentID === session.id).map(nodeOf),
});
useGlobalSessionsStore.getState().upsertSessions(sessions);

mount(() => {
  const opened = signal(sessions[0]);
  const sessionId = () => opened().id;
  const directory = openSessionDirectory({ sessionId, ownDirectory: () => opened().directory });
  followSubchatDirectory({ sessionId, directory });
  const stored = select(useSessionUIStore, (state) => state.currentSessionDirectory);
  const expandedParents = signal<Set<string>>(new Set());
  const ignore = () => undefined;
  const row = sidebarRowBindings(() => () => null, () => ({ entries: [], descendantIds: [] }), ignore)({
    node: nodeOf(sessions[0]), groupDirectory: PROJECT, projectId: "p1", pinnedSessionIds: new Set(), get expandedParents() { return expandedParents(); }, toggleParent: ignore,
    editingId: null, editingRowKey: null, setEditingId: ignore, setEditingRowKey: ignore, editTitle: "", setEditTitle: ignore,
    openSidebarMenuKey: null, setOpenSidebarMenuKey: ignore, startFolderRename: ignore,
  });
  return (
    <View class="h-[600px] w-[600px] flex-col bg-background">
      {sessions.map((session) => (
        <Button testID={`open-${session.id}`} label={session.id} onPress={() => {
          useSessionUIStore.setState({ currentSessionId: session.id, currentSessionDirectory: session.directory });
          opened.set(session);
        }} />
      ))}
      <Button testID="find-worktree" label="Find worktree" onPress={() => useSessionUIStore.setState({
        availableWorktreesByProject: new Map([[PROJECT, [{ path: WORKTREE, projectDirectory: PROJECT, branch: "fix", label: "fix" }]]]),
      })} />
      <Button testID="unfold" label="Unfold" onPress={() => expandedParents.set(new Set(["project:active:main"]))} />
      <Text testID="read">{`read:${directory()}`}</Text>
      <Text>{`stored:${stored() ?? ""}`}</Text>
      <Text>{row.showsOpenHiddenSession ? "parent marked" : "parent plain"}</Text>
    </View>
  );
});
