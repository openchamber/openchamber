import "../../src/host/install";

import { host, keymap, mount, signal, View } from "nsh";
import type { MessageShell, PartShell, SessionShell, TranscriptChange } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { useGitStore } from "@/stores/useGitStore";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useConfigStore } from "@/stores/useConfigStore";
import { quotaScopeKey, useQuotaStore } from "@/stores/useQuotaStore";
import { useUIStore } from "@/stores/useUIStore";

import { probe } from "../../harness/probe";
import { ChatColumn } from "../../src/app/chat/ChatColumn";
import { syncInboxPrompts } from "../../src/chat/pending-prompts";
import { createWorkStatusHost, registerWorkStatusHost } from "../../src/ported/components/layout/rightSlot";
import type { ChatData, ListedSession, OpenedSession } from "../../src/app/chat/chat-data";
import type { SessionRecord, WorkStatusSources } from "../../src/app/chat/work-status-sections";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { installComposerSync } from "./composer-sync";
import { Button } from "../../src/ui/button";
import { Input } from "../../src/ui/input/input";
import { Toaster } from "../../src/ui/sonner";
import { answerRecord, promptRecord } from "./message-records";

const DIRECTORY = "/work/app";
installComposerSync(DIRECTORY);
const scenario = String(host.params.case ?? "session");

const sessions: ListedSession[] = [
  { id: "parent", title: "Parent session", updated: 1_700_000_000_000, busy: false, parentId: null, directory: DIRECTORY },
  { id: "child", title: "Child session", updated: 1_700_000_100_000, busy: false, parentId: "parent", directory: DIRECTORY },
  {
    id: "operated", title: "Operator child", updated: 1_700_000_200_000, busy: false, parentId: "parent", directory: DIRECTORY,
    metadata: JSON.stringify({ openchamber: { kind: "operator-child", parentID: "parent" } }),
  },
];

const toolPart = (messageId: string): PartShell => ({
  id: `${messageId}:tool`, messageId, kind: "tool", tool: "read", status: "completed", target: "src/app.ts",
  additions: 0, deletions: 0, hasDiff: false, chars: 120, preview: null, live: false, started: 1_700_000_000_500, ended: 1_700_000_001_000,
});

const textPart = (messageId: string, preview: string): PartShell => ({
  id: `${messageId}:text:0`, messageId, kind: "text", tool: null, status: null, target: null,
  additions: 0, deletions: 0, hasDiff: false, chars: preview.length, preview, live: false, started: null, ended: null,
});

const history: MessageShell[] = [
  { id: "m1", role: "user", created: 1_700_000_000_000, completed: null, modelId: null, agent: null, finish: null, error: null, parts: [
    textPart("m1", "Read the app"),
    ...(scenario === "message-actions" ? [{ ...textPart("m1", ""), id: "m1:file:0", kind: "file", target: "example.png", mime: "image/png", size: 24 }] : []),
  ] },
  ...(scenario === "message-actions" ? [{
    id: "m2-early", role: "assistant", created: 1_700_000_000_050, completed: 1_700_000_000_090,
    finish: "tool-calls", parts: [textPart("m2-early", "I read the source.")],
  }] : []),
  {
    id: "m2", role: "assistant", created: 1_700_000_000_100, completed: 1_700_000_002_100, modelId: "fake-model", agent: "build",
    finish: "stop", error: null, parts: [toolPart("m2"), textPart("m2", "Done")],
  },
];
// Three prompts, so the prompt navigator rail shows (React's ChatViewport: at least three).
const promptHistory: MessageShell[] = ["one", "two", "three"].flatMap((name, index): MessageShell[] => [
  { id: `p-${name}`, role: "user", created: 1_700_000_000_000 + index * 1000, parts: [textPart(`p-${name}`, `Prompt ${name}`)] },
  { id: `a-${name}`, role: "assistant", created: 1_700_000_000_100 + index * 1000, completed: 1_700_000_000_200 + index * 1000,
    finish: "stop", parts: [textPart(`a-${name}`, `Answer ${name}`)] },
]);
const stoppedCase = scenario.startsWith("stopped");
const stoppedHistory: MessageShell[] = [
  history[0],
  { id: "m2", role: "assistant", created: 1_700_000_000_100, completed: 1_700_000_002_100, finish: "error",
    error: JSON.stringify({ type: "aborted", message: "aborted" }), parts: [textPart("m2", "Half an ans")] },
  { id: "m2-end", role: "idle", created: 1_700_000_002_200, parts: [], notice: JSON.stringify({ role: "idle", outcome: "interrupted" }) },
];
const delayedHistory = Array.from({ length: 24 }, (_, index) => ({
  ...history[0], id: `late-${index}`, created: history[0].created + index, parts: [textPart(`late-${index}`, `Question ${index}`)],
}));

const opened = signal<OpenedSession>({ session: "", loaded: false });
const connectionError = signal<string | null>(scenario === "error" ? "Connection closed" : null);

// SAFETY: the work status sections read role, ids, times, model, cost, tokens and skills of a message; the rest of Message stays out of the fixture.
const sessionRecords: SessionRecord[] = [
  { info: { id: "m1", sessionID: "child", role: "user", time: { created: 1_700_000_000_000 }, skills: [{ id: "review", name: "review" }] }, parts: [] },
  {
    info: {
      id: "m2", sessionID: "child", role: "assistant", parentID: "m1", time: { created: 1_700_000_000_100, completed: 1_700_000_121_100 },
      modelID: "fake-model", providerID: "fake", mode: "build", cost: 0.0075,
      tokens: { input: 1000, output: 200, reasoning: 0, cache: { read: 500, write: 0 } },
    },
    parts: [],
  },
] as never;

// SAFETY: as above; turn A costs $0.011, turn B $0.022.
const twoTurnRecords: SessionRecord[] = [
  { info: { id: "a1", sessionID: "child", role: "user", time: { created: 1_700_000_000_000 } }, parts: [] },
  {
    info: {
      id: "a2", sessionID: "child", role: "assistant", parentID: "a1", time: { created: 1_700_000_000_100, completed: 1_700_000_010_100 },
      modelID: "fake-model", providerID: "fake", mode: "build", cost: 0.011, tokens: { input: 100, output: 20, reasoning: 0, cache: { read: 0, write: 0 } },
    },
    parts: [],
  },
  { info: { id: "b1", sessionID: "child", role: "user", time: { created: 1_700_000_020_000 } }, parts: [] },
  {
    info: {
      id: "b2", sessionID: "child", role: "assistant", parentID: "b1", time: { created: 1_700_000_020_100, completed: 1_700_000_050_100 },
      modelID: "fake-model", providerID: "fake", mode: "build", cost: 0.022, tokens: { input: 200, output: 40, reasoning: 0, cache: { read: 0, write: 0 } },
    },
    parts: [],
  },
] as never;

const selectionRecords = [
  promptRecord("child", "m1", "Read the app"),
  answerRecord("child", "m2-early", "m1", "I read the source."),
  answerRecord("child", "m2", "m1", "Done"),
];

let transcriptListener: ((changes: TranscriptChange[]) => void) | null = null;

// As over HTTP in the test build: the session's data arrives after the card has mounted.
const LATE_DATA_MS = 300;
const lateData = scenario === "work-status-late";
const arrive = <T,>(value: T): Promise<T> => lateData
  ? new Promise((resolve) => setTimeout(() => resolve(value), LATE_DATA_MS))
  : Promise.resolve(value);

let turnRecords = twoTurnRecords;
const listChild = (idle: number) => useGlobalSessionsStore.getState().upsertSession({
  id: "child", projectID: "app", directory: DIRECTORY, title: "Child session", cost: 0.5,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1_700_000_000_000, updated: 1_700_000_050_100, idle },
});
if (scenario === "work-status-turns") listChild(1_700_000_050_100);
const failTurnAtOnce = () => {
  // SAFETY: a copy of the fixture's first prompt with another id and time.
  turnRecords = [...twoTurnRecords, { ...twoTurnRecords[0], info: { ...twoTurnRecords[0].info, id: "c1", time: { created: 1_700_000_060_000 } } } as never];
  listChild(1_700_000_060_100);
};

const workStatusSources: WorkStatusSources = {
  messages: (sessionId) => {
    probe(`workStatus.messages:${sessionId}`)();
    return arrive(scenario === "work-status-turns" ? turnRecords : sessionRecords);
  },
  session: () => arrive({ cost: scenario === "work-status-turns" ? 0.5 : 0.0075 }),
  knowledge: () => Promise.resolve({ notes: [], plans: [], memory: { global: 0, project: 0 } }),
  git: () => undefined,
};

const data: ChatData = {
  opened,
  connectionError,
  sessions: () => sessions,
  readAgain: async (sessionId) => { probe(`data.readAgain:${sessionId}`)(); },
  openSession: (sessionId) => {
    probe(`data.openSession:${sessionId}`)();
    opened.set({ session: sessionId, loaded: scenario !== "delayed-transcript", hasOlder: scenario === "timeline-long" });
  },
  loadOlder: async (sessionId) => {
    probe(`data.loadOlder:${sessionId}`)();
    opened.set({ ...opened(), hasOlder: false });
  },
  abort: (sessionId) => {
    probe(`data.abort:${sessionId}`)();
    return Promise.resolve();
  },
  source: {
    open: (): SessionShell => ({ id: opened().session, title: "Child session", directory: DIRECTORY, messages: history.length, parts: 4 }),
    messages: () => scenario === "delayed-transcript" ? [] : scenario.startsWith("prompts") ? promptHistory : stoppedCase ? stoppedHistory : history,
    // The shells carry a 160-character preview; the whole prompt runs past it.
    promptTexts: () => {
      probe("source.promptTexts")();
      return scenario === "timeline-long" ? [{ id: "m1", text: `Read the app ${"and more ".repeat(30)}deepword` }] : [];
    },
    subscribe: (listener: (changes: TranscriptChange[]) => void) => {
      probe("source.subscribe")();
      transcriptListener = listener;
      if (scenario === "subagent-busy" || scenario === "stopped-running") queueMicrotask(() => listener([{ kind: "busy", busy: true }]));
      return probe("source.unsubscribe");
    },
    send: (session, message) => {
      probe(`source.send:${session}:${message.text}`)();
      return Promise.resolve();
    },
  },
  workStatus: workStatusSources,
  readRecords: async () => selectionRecords,
  messageActions: scenario === "message-actions" ? {
    readText: async (_session, message) => message === "m1" ? "Read the app" : message === "m2-early" ? "I read the source." : "Done",
    setPin: async (session, _directory, message, pinned) => { probe(`message.pin:${session}:${message.id}:${pinned}`)(); },
    fork: async (session, message, _directory, after) => {
      probe(`message.fork:${session}:${message}:${after}`)();
      return null;
    },
    startFromAnswer: async (session, answer) => {
      probe(`message.start:${session}:${answer}`)();
      return null;
    },
    revert: async (session, message, _directory, files) => {
      probe(`message.revert:${session}:${message}:${files ? "files" : "conversation"}`)();
      transcriptListener?.([{ kind: "replace", messages: [], revert: { messageId: message, prompts: [{ id: message, text: "Read the app" }] } }]);
      return { filesUnchanged: true };
    },
    restore: async (session) => {
      probe(`message.restore:${session}`)();
      transcriptListener?.([{ kind: "replace", messages: history }]);
    },
  } : undefined,
};

const presetWorkStatusStores = () => {
  // SAFETY: the repository section reads the branch, the changed files and their diff stats of a directory's git state.
  useGitStore.setState({ directories: new Map([[DIRECTORY, {
    status: { current: "main", tracking: null, ahead: 0, behind: 0, isClean: false,
      files: [{ path: "src/a.ts" }, { path: "src/b.ts" }, { path: "src/c.ts" }],
      diffStats: { staged: {}, working: { "src/a.ts": { insertions: 20, deletions: 3 }, "src/b.ts": { insertions: 7, deletions: 2 } } } },
  }]]) } as never);
  // SAFETY: the usage section reads the configured providers' windows of the local quota scope.
  useQuotaStore.setState({
    savedDropdownProviderIds: ["claude"],
    scopes: { [quotaScopeKey(null)]: {
      results: [{ providerId: "claude", providerName: "Claude", ok: true, configured: true, fetchedAt: Date.now(),
        usage: { windows: { "5h": { usedPercent: 27, remainingPercent: 73, windowSeconds: 18_000, resetAfterSeconds: 3600, resetAt: null, resetAtFormatted: null, resetAfterFormatted: null } } } }],
      extensionProviders: [], loadedRuntimeKey: "fixture", isLoading: false, isFetchingProvider: {}, lastUpdated: Date.now(), error: null, refreshErrors: {}, unavailable: null,
    } },
  } as never);
};
if (scenario === "work-status-data" || scenario === "work-status-turns" || scenario === "work-status-docked") presetWorkStatusStores();
if (lateData) setTimeout(presetWorkStatusStores, LATE_DATA_MS);

if (scenario === "timeline" || scenario === "timeline-long" || scenario === "timeline-streaming") useUIStore.getState().setTimelineDialogOpen(true);
// The wider chat setting: the message column widens with it.
if (scenario === "prompts-wider") useUIStore.setState({ chatWidth: "wider" });
if (host.params.waiting) syncInboxPrompts("child", [{ id: "w1", text: "Also check the tests", created: 1_700_000_003_000, steer: host.params.waiting !== "queue", delivered: false, files: [] }]);
if (stoppedCase) useGlobalSessionsStore.getState().upsertSessions([{
  id: "child", title: "Child session", projectID: "project", directory: DIRECTORY, cost: 0, outcome: "interrupted",
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1_700_000_000_000, updated: 1_700_000_002_200, idle: 1_700_000_002_200 },
}]);
if (scenario === "message-actions") useConfigStore.setState({
  // The dialog that starts a session from an answer picks its model from what this load brings.
  loadProviders: async () => {
    // SAFETY: the model selection reads the ids and names of a provider and its models.
    useConfigStore.setState({ providers: [{ id: "fake", name: "Fake", models: [{ id: "fake-model", name: "Fake Model" }] }] as never, currentProviderId: "fake", currentModelId: "fake-model" });
  },
  loadAgents: async () => true,
});
useUIStore.getState().setAllowPromptingSubagentSessions(scenario !== "subagent-busy");
useUIStore.subscribe((state, previous) => {
  if (state.isTimelineDialogOpen !== previous.isTimelineDialogOpen) probe(`ui.timeline:${state.isTimelineDialogOpen}`)();
});

const workStatusHost = createWorkStatusHost();
const workStatusCase = scenario.startsWith("work-status");
if (workStatusCase) registerWorkStatusHost(workStatusHost);
if (scenario === "work-status-disabled") useUIStore.getState().setWorkStatusPanelEnabled(false);
if (scenario === "work-status-overlay") useUIStore.getState().setWorkStatusOverlayOpen(true);
useUIStore.subscribe((state, previous) => {
  if (state.workStatusPanelVisible !== previous.workStatusPanelVisible) probe(`ui.workStatusVisible:${state.workStatusPanelVisible}`)();
  if (state.workStatusOverlayOpen !== previous.workStatusOverlayOpen) probe(`ui.workStatusOverlay:${state.workStatusOverlayOpen}`)();
});

const waitingRun = {
  id: "deploy", parentSessionId: "child", directory: DIRECTORY, name: "Deploy", description: "Deploys the change", state: "awaiting-approval" as const,
  attempt: 0, createdAt: 1, currentPhase: null, phases: ["Publish"], agents: [], steps: [], questions: [], logs: [],
};
const operatorChild = (id: string, title: string) => ({
  id, projectID: "p", directory: DIRECTORY, parentID: "child", title, cost: 0, time: { created: 1, updated: 1 },
  metadata: { openchamber: { kind: "operator-child", parentID: "child" } }, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
if (scenario === "workflow-approval") {
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  useWorkflowRunsStore.setState({
    bySession: {
      child: { status: "ready", runs: [waitingRun] },
      helper: { status: "ready", runs: [{ ...waitingRun, id: "audit", name: "Audit", parentSessionId: "helper" }] },
      offline: { status: "error", runs: [] },
    },
    load: async (id) => { probe(`workflows.load:${id}`)(); },
  });
  useGlobalSessionsStore.getState().upsertSessions([operatorChild("helper", "Release helper"), operatorChild("offline", "Offline helper")]);
}

const sessionId = scenario === "operator-child" ? "operated"
  : ["session", "timeline", "timeline-long", "timeline-streaming", "timeline-closed", "prompts", "prompts-wider", "panel-clearance", "subagent-busy", "delayed-transcript", "message-actions", "background-work", "workflow-approval"].includes(scenario) || workStatusCase || stoppedCase ? "child"
  : null;

// Structural changes a streaming turn sends: the session starts, a tool runs and ends, a reply appears.
const streamTurn = () => {
  transcriptListener?.([{ kind: "busy", busy: true }]);
  transcriptListener?.([{ kind: "part", part: { ...toolPart("m2"), status: "running", ended: null } }]);
  transcriptListener?.([{ kind: "part", part: toolPart("m2") }]);
  transcriptListener?.([{ kind: "message", message: { id: "m3", role: "assistant", created: 1_700_000_003_000, parts: [textPart("m3", "More")] } }]);
  transcriptListener?.([{ kind: "busy", busy: false }]);
  probe("streamed")();
};
const runShell = (status: "running" | "completed") => {
  if (status === "running") transcriptListener?.([{ kind: "busy", busy: true }]);
  transcriptListener?.([{ kind: "message", message: { id: "m3", role: "assistant", created: 1_700_000_003_000, parts: [
    { ...toolPart("m3"), tool: "shell", target: "make", status, canBackground: status === "running" ? true : null, ended: status === "running" ? null : 1_700_000_004_000 },
  ] } }]);
};
if (scenario === "background-work") {
  let calls = 0;
  opencodeClient.backgroundSessionWork = async (id, directory) => {
    probe(`session.background:${id}:${directory ?? ""}`)();
    calls += 1;
    if (calls === 1) throw new Error("refused");
    runShell("completed");
  };
}
// With the Timeline open the modal covers the column, so the turn streams on its own once it shows.
if (scenario === "timeline-streaming") setTimeout(streamTurn, 2000);

function ChatApp() {
  return (
    <View class="flex-1 flex-row bg-background">
      <ChatColumn
        data={data}
        testID="chat"
        sessionId={sessionId}
        directory={sessionId ? DIRECTORY : null}
        openSession={(id, directory) => probe(`openSession:${id}:${directory ?? ""}`)()}
        onAutoOpenDraft={scenario === "draft" ? probe("autoOpenDraft") : undefined}
        renderComposer={(input) => (
          <>
            {input.revertRow}
            <Button
              testID="fake-composer"
              label={`Send to ${input.sessionId()}`}
              onPress={() => void input.send({ text: "hello", attachments: [] })}
            />
            {scenario === "panel-clearance" ? (
              <>
                <Button testID="open-panel" label="Open panel" onPress={() => input.onFloatingPanelClearance({ clearance: 120, tailReserve: 120 })} />
                <Button testID="close-panel" label="Close panel" onPress={() => input.onFloatingPanelClearance(null)} />
              </>
            ) : null}
          </>
        )}
      />
      {host.params.beside ? <View class="shrink-0" style={{ width: Number(host.params.beside) }} /> : null}
      {scenario === "timeline-closed" ? <Button testID="stream" label="Stream" onPress={streamTurn} /> : null}
      {scenario === "background-work" ? <><Button testID="run-shell" label="Run shell" onPress={() => runShell("running")} /><Toaster /></> : null}
      {scenario === "workflow-approval" ? (
        <>
          <Button testID="decline-run" label="Decline elsewhere" onPress={() => useWorkflowRunsStore.getState().apply({ ...waitingRun, state: "declined" })} />
          <Button testID="rename-helper" label="Rename helper" onPress={() => useGlobalSessionsStore.getState().upsertSessions([operatorChild("helper", "Renamed helper")])} />
        </>
      ) : null}
      {scenario === "prompts" ? (
        <Button testID="toggle-navigator" label="Toggle navigator" onPress={() => useUIStore.getState().togglePromptNavigatorPanel()} />
      ) : null}
      {scenario === "delayed-transcript" ? (
        <Button testID="deliver-transcript" label="Deliver transcript" onPress={() => {
          transcriptListener?.([{ kind: "replace", messages: delayedHistory }]);
          opened.set({ session: "child", loaded: true });
        }} />
      ) : null}
      {scenario === "work-status-docked" ? (
        // As the right zone's host lays the card out (ui/context-panel.tsx): absolute, a row, full height.
        // Out of the row, so it takes no width from the chat area that the card needs.
        <View class="absolute inset-x-0 top-0 h-[600px]">
          <View testID="work-status-host" class="absolute inset-y-0 end-0 flex-row">{() => workStatusHost.content()?.()}</View>
        </View>
      ) : workStatusCase ? <View testID="work-status-host">{() => workStatusHost.content()?.()}</View> : null}
      {scenario === "work-status" || scenario === "work-status-disabled" ? (
        <View class="absolute bottom-0 end-0">
          <Button testID="open-overlay" label="Open work status" onPress={() => useUIStore.getState().setWorkStatusOverlayOpen(true)} />
        </View>
      ) : null}
      {scenario === "work-status-overlay" ? (
        <View class="gap-2">
          <Button testID="outside-work-status" label="Outside" onPress={probe("outside.pressed")} />
          {/* A text field outside the card, as the composer the test build clicks. */}
          <View testID="outside-field" class="w-[200px] p-2">
            <Input label="Outside field" onChange={(value) => probe(`outside.field:${value}`)()} />
          </View>
        </View>
      ) : null}
      {scenario === "work-status-turns" ? (
        <Button
          testID="start-turn"
          label="Start turn C"
          onPress={() => {
            transcriptListener?.([{ kind: "busy", busy: true }]);
            probe("transcript.busy")();
          }}
        />
      ) : null}
      {/* Out of the row, so it takes no width from the chat area that the card needs. */}
      {scenario === "work-status-turns" ? (
        <View class="absolute bottom-0 end-0">
          <Button testID="fail-turn" label="Fail turn C" onPress={failTurnAtOnce} />
          <Button testID="end-turn" label="End turn C" onPress={() => transcriptListener?.([{ kind: "busy", busy: false }])} />
          <Button testID="end-row" label="End row C" onPress={() => { listChild(1_700_000_055_100); probe("row.ended")(); }} />
        </View>
      ) : null}
    </View>
  );
}

if (scenario === "message-actions") keymap.bind("ctrl+alt+r", () => {
  transcriptListener?.([{ kind: "replace", messages: history.map((message) => ({ ...message, created: message.created + 60_000 })) }]);
  listChild(1_700_000_050_100);
  probe("transcript.readAgain")();
}, { when: "always", forFocus: true, overFocused: true });

bridgeI18n();
mount(ChatApp);
