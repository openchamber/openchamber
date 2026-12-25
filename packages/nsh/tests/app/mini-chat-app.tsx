import "../../src/host/install";

import { host, mount, signal, View } from "nsh";
import type { GitByDirectory, MessageShell, PartShell, SessionShell, TranscriptChange } from "openchamber-native";

import type { Session } from "@/lib/opencode/model";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { markMiniChatWindow } from "@/lib/miniChatWindow";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { probe } from "../../harness/probe";
import type { ListedSession, OpenedSession } from "../../src/app/chat/chat-data";
import type { MiniChatData } from "../../src/app/mini-chat/mini-chat-data";
import { MiniChatView } from "../../src/app/mini-chat/MiniChatView";
import type { SwitcherNative } from "../../src/app/session-switcher";
import type { SidebarSessions } from "../../src/app/sidebar/native-source";
import { bridgeSync } from "../../src/state/sync-bridge";
import { Button } from "../../src/ui/button";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { installComposerSync } from "./composer-sync";

const DIRECTORY = "/work/app";
installComposerSync(DIRECTORY);
bridgeI18n();
const scenario = String(host.params.case ?? "session");
useUIStore.setState({ allowPromptingSubagentSessions: scenario !== "read-only" });

const sessions: ListedSession[] = [
  { id: "parent", title: "Parent session", updated: 1_700_000_000_000, busy: false, parentId: null, directory: DIRECTORY, projectId: "p1", created: 1_700_000_000_000, cost: 0 },
  { id: "child", title: "Child session", updated: 1_700_000_100_000, busy: false, parentId: "parent", directory: DIRECTORY, projectId: "p1", created: 1_700_000_100_000, cost: 0 },
];

const textPart = (messageId: string, preview: string): PartShell => ({
  id: `${messageId}:text:0`, messageId, kind: "text", tool: null, status: null, target: null,
  size: preview.length, additions: 0, deletions: 0, hasDiff: false, preview, live: false, started: null, ended: null,
});

const history: MessageShell[] = [
  { id: "m1", role: "user", created: 1_700_000_000_000, completed: null, modelId: null, agent: null, finish: null, error: null, parts: [textPart("m1", "Read the app")] },
  {
    id: "m2", role: "assistant", created: 1_700_000_000_100, completed: 1_700_000_002_100, modelId: "fake-model", agent: "build",
    finish: "stop", error: null, parts: [textPart("m2", "Done")],
  },
];

// SAFETY: the header reads only a project's id, path and label.
useProjectsStore.setState({ projects: [{ id: "p1", path: DIRECTORY, label: "Seeded project" }] as never, activeProjectId: "p1" });

const globalSession = (row: ListedSession): Session => {
  const value: Session = {
    id: row.id, title: row.title, projectID: "p1", directory: DIRECTORY, cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: row.created, updated: row.updated },
  };
  if (row.parentId) value.parentID = row.parentId;
  return value;
};
const OTHER: ListedSession = { id: "other", title: "Other session", updated: 1_700_000_200_000, busy: false, parentId: null, directory: DIRECTORY, projectId: "p1", created: 1_700_000_200_000, cost: 0 };
sessions.push(OTHER);
useGlobalSessionsStore.setState({
  activeSessions: sessions.map(globalSession),
  archivedSessions: [],
  loadSessions: async () => ({ activeSessions: useGlobalSessionsStore.getState().activeSessions, archivedSessions: [] }),
  refreshRecentSessions: async () => true,
});
useSessionUIStore.setState({
  currentSessionId: null,
  setCurrentSession: async (id: string | null, directory?: string | null) => {
    probe(`store.setCurrentSession:${id}`)();
    useSessionUIStore.setState((state) => ({ currentSessionId: id, currentSessionDirectory: directory ?? null, newSessionDraft: { ...state.newSessionDraft, open: false } }));
  },
});
markMiniChatWindow();
const switcherNative: SwitcherNative = {
  sessions: signal<SidebarSessions>({ entries: [] }),
  git: signal<GitByDirectory>({ entries: [{ directory: DIRECTORY, branch: "feature/mini", clean: true, worktrees: [] }] }),
};

const opened = signal<OpenedSession>({ session: "", loaded: false });

const data: MiniChatData = {
  opened,
  connectionError: () => null,
  sessions: () => sessions,
  readAgain: async (sessionId) => { probe(`data.readAgain:${sessionId}`)(); },
  openSession: (sessionId) => {
    probe(`data.openSession:${sessionId}`)();
    if (sessionId !== "missing") opened.set({ session: sessionId, loaded: true });
  },
  source: {
    open: (): SessionShell => ({ id: opened().session, title: "Child session", directory: DIRECTORY, messages: history.length, parts: 2 }),
    messages: () => history,
    subscribe: (_listener: (changes: TranscriptChange[]) => void) => probe("source.unsubscribe"),
    send: (session, message) => {
      probe(`source.send:${session}:${message.text}`)();
      return Promise.resolve();
    },
  },
  messageActions: {
    readText: async () => "Done",
    setPin: async () => undefined,
    fork: async () => null,
  },
  branches: () => [{ directory: DIRECTORY, branch: "feature/mini" }],
  home: () => null,
};

function MiniChatApp() {
  bridgeSync({
    directory: () => DIRECTORY,
    sessions: () => ({ entries: [] }),
    live: () => ({ loaded: true, items: [] }),
    load: async () => {},
  });
  return (
    <View class="flex-1 bg-background">
      <MiniChatView
        data={data}
        testID="mini"
        request={scenario === "draft" ? { sessionId: null, directory: null, projectId: null }
          : scenario === "project-draft" ? { sessionId: null, directory: DIRECTORY, projectId: "p1" }
            : { sessionId: scenario === "missing" ? "missing" : "child", directory: DIRECTORY, projectId: null }}
        switcherNative={switcherNative}
        windowActions={{
          setPinned: (pinned) => {
            probe(`window.pinned:${pinned}`)();
            return Promise.resolve();
          },
          focusMain: (request) => {
            probe(`window.focusMain:${"sessionId" in request ? `${request.sessionId}:${request.directory}` : `draft:${request.directory}:${request.projectId}`}`)();
            return Promise.resolve(true);
          },
          closeCurrentWindow: probe("window.close"),
        }}
        renderDraftComposer={() => (
          <Button testID="fake-draft-composer" label={`Draft in ${useSessionUIStore.getState().newSessionDraft.target}`}
            onPress={() => void useSessionUIStore.getState().setCurrentSession("child", DIRECTORY)} />
        )}
        renderComposer={(input) => (
          <Button
            testID="fake-composer"
            label={`Send to ${input.sessionId()}`}
            onPress={() => void input.send({ text: "hello", attachments: [] })}
          />
        )}
      />
    </View>
  );
}

mount(MiniChatApp);
