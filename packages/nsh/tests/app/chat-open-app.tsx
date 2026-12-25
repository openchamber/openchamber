import "../../src/host/install";

import { effect, host, mount, signal, Text, untracked, View } from "nsh";
import type { MessageShell, PartShell, SessionShell, TranscriptChange } from "openchamber-native";

import type { Session } from "@/lib/opencode/model";
import { opencodeClient } from "@/lib/opencode/client";
import type { SpaceEntry } from "@/lib/spaces/spaces-api";
import { useSpacesStore } from "@/lib/spaces/spaces-store";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { applyGlobalSessionStatusEvents } from "@/sync/global-session-status";
import { markSessionUnreadSeen } from "@/sync/session-unread";

import { ChatColumn } from "../../src/app/chat/ChatColumn";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { installComposerSync } from "./composer-sync";
import type { ChatData, ListedSession, OpenedSession } from "../../src/app/chat/chat-data";
import { Button } from "../../src/ui/button";
import { LONG_TURN_STEPS, OPEN_CASES, TURNS, turnCompleted, type OpenCase } from "./chat-open-keys";

const DIRECTORY = "/work/app";
installComposerSync(DIRECTORY);
const SPACE_ID = "0000000000a1";
const SPACE_DIRECTORY = `/spaces/${SPACE_ID}/work`;
const spaceCase = host.params.space;
const spaceEntry = (state: SpaceEntry["state"]): SpaceEntry => ({
  id: SPACE_ID, name: "Docs", state, placeId: "docker", machine: null, projectDirectory: DIRECTORY, directory: SPACE_DIRECTORY,
  projectFolder: { path: DIRECTORY, found: true }, stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null,
  needsAccess: [], accessFailures: [], damage: null, setup: null,
});
if (spaceCase) useSpacesStore.getState().addJourneyEntry(spaceEntry("exited"));
const OTHER_DIRECTORY = "/work/elsewhere";
// The test build's AppRoot makes a new chat column for each session, and its rows come over HTTP after it mounts.
const rebuild = host.params.column === "rebuild";
const ROWS_LATE_MS = 100;
const isOpenCase = (value: string): value is OpenCase => Object.hasOwn(OPEN_CASES, value);
const requested = String(host.params.case ?? "read");
const setup = OPEN_CASES[isOpenCase(requested) ? requested : "read"];

const part = (messageId: string, kind: "text" | "tool", index: number): PartShell => ({
  id: `${messageId}:${kind}:${index}`, messageId, kind, tool: kind === "tool" ? "read" : null, status: kind === "tool" ? "completed" : null,
  target: kind === "tool" ? "src/app.ts" : null, additions: 0, deletions: 0, hasDiff: false, chars: 4, preview: kind === "text" ? "Done" : null,
  live: false, started: null, ended: null,
});

const steps = (session: string, turn: number): MessageShell[] => {
  if (session !== "main" || turn !== TURNS || !setup.longLast) return [];
  return Array.from({ length: LONG_TURN_STEPS }, (_, step) => {
    const id = `${session}-s${turn}-${step}`;
    const at = turnCompleted(turn) - 700 + step;
    return { id, role: "assistant", created: at, completed: at, modelId: "model", agent: "build", finish: "tool-calls", error: null, parts: [part(id, "text", 0)] };
  });
};

const historyOf = (session: string): MessageShell[] => Array.from({ length: TURNS }, (_, at) => {
  const turn = at + 1;
  const user = `${session}-u${turn}`;
  const assistant = `${session}-a${turn}`;
  return [
    { id: user, role: "user", created: turnCompleted(turn) - 900, completed: null, modelId: null, agent: null, finish: null, error: null, parts: [part(user, "text", 0)] },
    ...steps(session, turn),
    {
      id: assistant, role: "assistant", created: turnCompleted(turn) - 800, completed: turnCompleted(turn), modelId: `model-${turn}`, agent: "build",
      finish: "stop", error: null, parts: steps(session, turn).length > 0 ? [part(assistant, "text", 1)] : [part(assistant, "tool", 0), part(assistant, "text", 1)],
    },
  ] satisfies MessageShell[];
}).flat();

const row = (id: string, viewed: number, busy: boolean): ListedSession => ({
  id, title: id, updated: turnCompleted(TURNS), busy, parentId: null, projectId: "project", directory: DIRECTORY,
  created: turnCompleted(1) - 1000, idle: turnCompleted(TURNS), viewed,
});

const sessions: ListedSession[] = [
  row("main", setup.viewed, setup.busy),
  row("other", turnCompleted(TURNS), false),
];

const record = (id: string, viewed: number): Session => ({
  id, title: id, projectID: "project", directory: DIRECTORY, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: turnCompleted(1) - 1000, updated: turnCompleted(TURNS), idle: turnCompleted(TURNS), viewed },
});

opencodeClient.viewSession = () => Promise.resolve();
useGlobalSessionsStore.getState().upsertSessions([record("main", setup.viewed), record("other", turnCompleted(TURNS))]);

const startSubagent = () => {
  const child = { ...record("child", 0), parentID: "main", time: { created: turnCompleted(TURNS) + 1000, updated: turnCompleted(TURNS) + 1000 } };
  useGlobalSessionsStore.getState().upsertSessions([child]);
  applyGlobalSessionStatusEvents(DIRECTORY, [{ type: "session.status", properties: { sessionID: "child", status: { type: "busy" } } }]);
};

const opened = signal<OpenedSession>(spaceCase === "failed" ? { session: "main", loaded: false, failed: true } : { session: "", loaded: false });
const opens = signal(0);
const composerWorking = signal<() => boolean>(() => false);
const current = signal({ session: spaceCase === "other-first" ? "other" : "main", directory: spaceCase && spaceCase !== "other-first" && spaceCase !== "running-first" ? SPACE_DIRECTORY : DIRECTORY });
const listeners = new Set<(changes: TranscriptChange[]) => void>();

const data: ChatData = {
  opened,
  connectionError: () => null,
  sessions: () => sessions,
  readAgain: async () => {},
  openSession: (sessionId) => {
    opens.set(untracked(opens) + 1);
    opened.set({ session: sessionId, loaded: false });
    const deliver = () => {
      opened.set({ session: sessionId, loaded: true });
      const changes: TranscriptChange[] = [{ kind: "replace", messages: historyOf(sessionId) }, { kind: "busy", busy: sessionId === "main" && setup.busy }];
      for (const listener of listeners) listener(changes);
    };
    if (rebuild) setTimeout(deliver, ROWS_LATE_MS);
    else queueMicrotask(deliver);
  },
  abort: () => Promise.resolve(),
  source: {
    open: (): SessionShell => ({ id: opened().session, title: opened().session, directory: DIRECTORY, messages: 0, parts: 0 }),
    messages: () => [],
    subscribe: (next: (changes: TranscriptChange[]) => void) => {
      listeners.add(next);
      return () => {
        listeners.delete(next);
      };
    },
    send: () => Promise.resolve(),
  },
};

const column = (sessionId: () => string, directory: () => string) => (
  <ChatColumn
    data={data}
    testID="chat"
    sessionId={sessionId()}
    directory={directory()}
    openSession={() => undefined}
    renderComposer={(input) => {
      untracked(() => composerWorking.set(input.working));
      return <View testID="fake-composer" />;
    }}
  />
);

// One column that follows the session, as the desktop app keeps it.
const KeptColumn = () => column(() => current().session, () => current().directory);

// A new column for each session, as the test build's AppRoot makes it.
const RebuiltColumn = () => (
  <View class="min-h-0 flex-1">
    {() => {
      const { session, directory } = current();
      return untracked(() => column(() => session, () => directory));
    }}
  </View>
);

function ChatOpenApp() {
  effect(() => {
    const id = current().session;
    queueMicrotask(() => markSessionUnreadSeen(id));
  });
  return (
    <View class="flex-1 bg-background">
      <View class="flex-row gap-2 p-2">
        <Button testID="open-main" label="Main" onPress={() => current.set({ session: "main", directory: DIRECTORY })} />
        <Button testID="open-other" label="Other" onPress={() => current.set({ session: "other", directory: DIRECTORY })} />
        <Button testID="start-subagent" label="Subagent" onPress={startSubagent} />
        <Button testID="open-main-elsewhere" label="Main elsewhere" onPress={() => current.set({ session: "main", directory: OTHER_DIRECTORY })} />
        <Button testID="open-main-space" label="Main in space" onPress={() => current.set({ session: "main", directory: SPACE_DIRECTORY })} />
        <Button testID="open-other-space" label="Other in space" onPress={() => current.set({ session: "other", directory: SPACE_DIRECTORY })} />
        <Button testID="space-runs" label="Space runs" onPress={() => useSpacesStore.getState().addJourneyEntry(spaceEntry("running"))} />
        <Text>{`opened ${opens()}`}</Text>
        <Text>{composerWorking()() ? "composer working" : "composer idle"}</Text>
      </View>
      {rebuild ? <RebuiltColumn /> : <KeptColumn />}
    </View>
  );
}

bridgeI18n();
mount(ChatOpenApp);
