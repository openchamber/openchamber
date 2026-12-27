import { computed } from "nsh";
import { expect, test } from "nsh/test";
import { Transcript as NativeTranscript, type MessageShell, type PartShell, type SessionShell, type TranscriptChange } from "openchamber-native";

import { opencodeClient } from "@/lib/opencode/client";
import type { SyntheticMessage } from "@/lib/opencode/model";
import { applyGlobalSessionStatusEvents } from "@/sync/global-session-status";
import { useWorkflowRunsStore } from "@/lib/workflows/store";
import { useUIStore } from "@/stores/useUIStore";
import { notifyStreamGap } from "@/sync/stream-gap";
import { useGlobalSessionsStore } from "@/stores/useGlobalSessionsStore";
import { syncInboxPrompts } from "../../src/chat/pending-prompts";
import type { Row } from "../../src/chat/rows";
import { storedFailure } from "../../src/chat/turn-failure";
import { leadActivity, leadKeyOf } from "../../src/state/lead-chat";
import { createTranscriptStore } from "../../src/stores/transcript";
import type { TranscriptMessage, TranscriptSource } from "../../src/sources/transcript-source";

const session: SessionShell = { id: "s", title: "t", directory: "/p", messages: 0, parts: 0 };

function part(id: string, messageId: string, kind = "text", tool?: string): PartShell {
  return { id, messageId, kind, tool, status: kind === "tool" ? "pending" : undefined, additions: 0, deletions: 0, hasDiff: false, size: 0, live: false };
}

function user(id: string): MessageShell {
  return { id, role: "user", created: 1, parts: [part(`${id}:text:0`, id)] };
}

function userWithFile(id: string, name: string, mime: string, size: number): MessageShell {
  const file = { ...part(`${id}:file:0`, id, "file"), target: name, mime, size };
  return { id, role: "user", created: 1, parts: [part(`${id}:text:0`, id), file] };
}

function assistant(id: string, parts: PartShell[]): MessageShell {
  return { id, role: "assistant", created: 2, completed: 3, finish: "stop", parts };
}

function source(initial: MessageShell[], send: (session: string, message: TranscriptMessage) => Promise<void> = async () => {}) {
  let listener: ((changes: TranscriptChange[]) => void) | undefined;
  return {
    open: () => session,
    messages: () => initial,
    subscribe: (next: (changes: TranscriptChange[]) => void) => {
      listener = next;
      return () => {
        listener = undefined;
      };
    },
    send,
    emit: (changes: TranscriptChange[]) => listener?.(changes),
  } satisfies TranscriptSource & { emit: (changes: TranscriptChange[]) => void };
}

const users = (rows: Row[]) => rows.flatMap((row) => (row.kind === "user" ? [row.messageId] : []));
const texts = (rows: Row[]) => rows.flatMap((row) => (row.kind === "text" ? [row] : []));
const fold = (rows: Row[]) => rows.find((row) => row.kind === "fold");

test("a mention reveals its exact message after the target session's history arrives", () => {
  const live = source([]);
  const store = createTranscriptStore(live);
  store.load();
  expect(store.revealMessage("first-answer")).toBe(false);
  const target = part("first-tool", "first-answer", "tool", "shell");
  live.emit([{ kind: "replace", messages: [
    user("first-question"), assistant("first-answer", [target, part("second-tool", "first-answer", "tool", "edit")]),
    assistant("final-answer", [part("final-text", "final-answer")]), user("last-question"),
  ] }]);
  expect(fold(store.rows())?.open).toBe(false);
  expect(store.revealMessage("first-answer")).toBe(true);
  const request = store.scrollRequest();
  if (!request || !("index" in request)) throw new Error("no scroll to a message");
  const row = store.rows()[request.index];
  expect(row.kind === "tool" && row.partId).toBe("first-tool");
  expect(store.revealMessage("last-question")).toBe(true);
  expect(store.scrollRequest()).toEqual({ index: store.rows().findIndex((item) => item.kind === "user" && item.messageId === "last-question") });
});

test("a page read rebuilds the rows in its order and keeps selection and folds", () => {
  const u1 = user("u1");
  const a1 = assistant("a1", [part("a1:tool:0", "a1", "tool", "shell"), part("a1:text:1", "a1")]);
  const a2 = assistant("a2", [part("a2:text:0", "a2")]);
  const u2 = user("u2");
  const live = source([u1, a1, a2]);
  const store = createTranscriptStore(live);
  store.load();

  const open = fold(store.rows());
  expect(open?.open).toBe(false);
  if (!open) throw new Error("the first turn has no fold");
  store.toggle(open);
  store.select("picked");
  void store.send("s", { text: "next", attachments: [] });

  const first = user("old");
  live.emit([{ kind: "prepend", messages: [first, u1, a1, a2] }]);
  expect(store.sentPrompt()).toBe(null);
  expect(users(store.rows())).toEqual(["old", "u1"]);

  live.emit([{ kind: "replace", messages: [first, u1, a1, u2, a2] }, { kind: "busy", busy: false }]);

  expect(users(store.rows())).toEqual(["old", "u1", "u2"]);
  expect(texts(store.rows()).map((row) => row.partId)).toEqual(["a1:text:1", "a2:text:0"]);
  expect(texts(store.rows())[1].turnId).toBe("u2");
  expect(store.selection()).toBe("picked");
  expect(fold(store.rows())?.open).toBe(true);
  expect(store.sentPrompt()).toBe("u2");
});

test("a rejected prompt is reported and stops waiting for a new message", async () => {
  const live = source([], async () => {
    throw new Error("server said no");
  });
  const store = createTranscriptStore(live);
  store.load();

  let caught: unknown;
  try {
    await store.send("s", { text: "hello", attachments: [] });
  } catch (error) {
    caught = error;
  }

  expect(String(caught)).toContain("server said no");
  live.emit([{ kind: "replace", messages: [user("u1")], busy: false }]);
  expect(store.sentPrompt()).toBe(null);
});

test("a chat opened with its history already read knows why its last turn failed", () => {
  const error = { type: "provider.no-route", message: "Model unavailable" };
  const end: MessageShell = { id: "end", role: "idle", created: 9, parts: [], notice: JSON.stringify({ role: "idle", outcome: "failed", error }) };
  const live = source([user("u1"), end]);
  const store = createTranscriptStore(live);
  store.load();
  expect(storedFailure(store.messages(), undefined)?.recordedError).toEqual(error);
  live.emit([{ kind: "message", message: user("u2") }]);
  expect(storedFailure(store.messages(), undefined)).toBe(null);
});

test("a prompt keeps the files it was sent with", async () => {
  const calls: TranscriptMessage[] = [];
  const live = source([], async (_session, message) => {
    calls.push(message);
  });
  const store = createTranscriptStore(live);
  store.load();
  const attachment = { id: 1, filename: "shot.png", mimeType: "image/png", size: 12, source: "paste" as const, file: new File([new Uint8Array(12)], "shot.png", { type: "image/png" }) };

  await store.send("u2", { text: "look", attachments: [attachment] });

  expect(calls).toEqual([{ text: "look", attachments: [attachment] }]);
});

test("a user message names the files it carries", () => {
  const live = source([userWithFile("u1", "shot.png", "image/png", 12)]);
  const store = createTranscriptStore(live);
  store.load();

  const row = store.rows().find((entry) => entry.kind === "user");
  if (row?.kind !== "user") throw new Error("no user row");
  expect(row.files.map((file) => [file.target, file.mime, file.size])).toEqual([["shot.png", "image/png", 12]]);
});

test("a prompt carries the session the composer was showing", async () => {
  const calls: [string, string][] = [];
  const live = source([], async (session, message) => {
    calls.push([session, message.text]);
  });
  const store = createTranscriptStore(live);
  store.load();

  await store.send("u2", { text: "hello", attachments: [] });

  expect(calls).toEqual([["u2", "hello"]]);
});

test("a removed prompt moves its answer under the turn before, also when the answer changes in the same batch", () => {
  const u1 = user("u1");
  const a1 = assistant("a1", [part("a1:text:0", "a1")]);
  const u2 = user("u2");
  const a2 = assistant("a2", [part("a2:text:0", "a2")]);
  const live = source([u1, a1, u2, a2]);
  const store = createTranscriptStore(live);
  store.load();

  live.emit([
    { kind: "removed", message: { ...u2, parts: [] } },
    { kind: "part", part: { ...part("a2:text:0", "a2"), live: true } },
  ]);

  expect(users(store.rows())).toEqual(["u1"]);
  expect(texts(store.rows()).every((row) => row.turnId === "u1")).toBe(true);
  expect(texts(store.rows()).some((row) => row.partId === "a2:text:0")).toBe(true);
});

test("a compaction that arrives under a closed group takes the group's space away", () => {
  const work = { ...assistant("a1", [part("one", "a1", "tool", "shell"), part("two", "a1", "tool", "shell")]), finish: "tool-calls" };
  const compaction: MessageShell = {
    id: "c1", role: "notice", created: 4, parts: [],
    notice: JSON.stringify({ role: "compaction", status: "completed", reason: "manual", summary: "Short.", time: { created: 4 } }),
  };
  const live = source([user("u1"), work]);
  const store = createTranscriptStore(live);
  store.load();
  const spaced = () => store.rows().flatMap((row) => (row.gapBelow ? [row.kind] : []));
  expect(spaced()).toEqual(["group"]);
  live.emit([{ kind: "message", message: compaction }]);
  expect(spaced()).toEqual(["notice"]);
});

test("a new turn and a part change splice only what they changed", () => {
  const u1 = user("u1");
  const a1 = assistant("a1", [part("a1:text:0", "a1")]);
  const live = source([u1, a1]);
  const store = createTranscriptStore(live);
  store.load();
  const before = store.list();
  const kept = store.rows()[0];

  const u2 = user("u2");
  live.emit([{ kind: "message", message: u2 }, { kind: "message", message: assistant("a2", [part("a2:tool:0", "a2", "tool", "shell")]) }]);

  const after = store.list();
  expect(after.spliceFrom?.(before)).toEqual([before.length, 0, after.length - before.length]);
  expect(store.rows()[0]).toBe(kept);
  expect(users(store.rows())).toEqual(["u1", "u2"]);
  expect(store.sticky()).toEqual([0, before.length]);

  live.emit([{ kind: "part", part: { ...part("a2:tool:0", "a2", "tool", "shell"), status: "running" } }]);
  const running = store.list();
  expect(running.spliceFrom?.(after)).toEqual([before.length + 1, 1, 1]);

  live.emit([{ kind: "busy", busy: true }]);
  expect(store.list().spliceFrom?.(running)?.[0]).toBeGreaterThanOrEqual(before.length);
  expect(store.list().spliceFrom?.(before)).toBe(undefined);
  expect(store.rows()[0]).toBe(kept);
});

test("a native snapshot which appends a prompt while busy publishes a one-row splice", () => {
  const u1 = user("u1");
  const a1 = assistant("a1", [part("a1:text:0", "a1")]);
  const live = source([u1, a1]);
  const store = createTranscriptStore(live);
  store.load();
  const before = store.list();

  live.emit([
    { kind: "replace", messages: [user("u1"), assistant("a1", [part("a1:text:0", "a1")]), user("u2")] },
    { kind: "busy", busy: true },
  ]);

  const after = store.list();
  expect(after.spliceFrom?.(before)).toEqual([before.length, 0, 1]);
  expect(after.rows.slice(0, before.length)).toEqual(before.rows);
  expect(after.rows.at(-1)?.key).toBe("u:u2");
});

test("a row's message and the prompt list follow each change without a rebuild", () => {
  const live = source([user("u1"), assistant("a1", [part("a1:text:0", "a1")])]);
  const store = createTranscriptStore(live);
  store.load();
  const rowOf = (partId: string) => store.rows().findIndex((row) => row.kind === "text" && row.partId === partId);
  expect(store.anchorAt(rowOf("a1:text:0"), 0)?.messageId).toBe("a1");
  const prompts = store.prompts();
  expect(prompts).toEqual(["u1"]);

  live.emit([{ kind: "part", part: part("a1:text:1", "a1") }]);
  expect(store.anchorAt(rowOf("a1:text:1"), 0)?.messageId).toBe("a1");
  expect(store.prompts()).toBe(prompts);

  live.emit([{ kind: "message", message: user("u2") }, { kind: "message", message: assistant("a2", [part("a2:text:0", "a2")]) }]);
  expect(store.anchorAt(rowOf("a2:text:0"), 0)?.messageId).toBe("a2");
  expect(store.prompts()).toEqual(["u1", "u2"]);

  live.emit([{ kind: "removed", message: { id: "a2", role: "assistant", created: 0, parts: [] } }]);
  expect(rowOf("a2:text:0")).toBe(-1);
  expect(store.anchorAt(rowOf("a1:text:1"), 0)?.messageId).toBe("a1");
});

function step(id: string, finish: string | undefined, parts: PartShell[]): MessageShell {
  const shell: MessageShell = { id, role: "assistant", created: 2, parts };
  return finish ? { ...shell, completed: 3, finish } : shell;
}

const calls = (messageId: string, count: number) =>
  Array.from({ length: count }, (_, at) => ({ ...part(`${messageId}:tool:${at}`, messageId, "tool", "shell"), status: "completed", started: 10, ended: 20 }));
const shownTools = (rows: Row[], turnId: string) =>
  rows.flatMap((row) => (row.kind === "tool" && row.turnId === turnId ? [row.partId] : []));
const foldOf = (rows: Row[], turnId: string) => rows.find((row) => row.kind === "fold" && row.turnId === turnId);

test("a prompt sent between two steps keeps the turn it cut into in view until its answer is complete", () => {
  const u1 = user("u1");
  const earlier = Array.from({ length: 7 }, (_, at) => step(`e${at}`, "tool-calls", [part(`e${at}:text`, `e${at}`)]));
  const s1 = step("s1", "tool-calls", calls("s1", 8));
  const live = source([u1, ...earlier, s1]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  const working = store.rows().filter((row) => row.turnId === "u1");
  expect(shownTools(working, "u1")).toEqual(["s1:tool:1", "s1:tool:2", "s1:tool:3", "s1:tool:4", "s1:tool:5", "s1:tool:6", "s1:tool:7"]);
  expect(foldOf(working, "u1")).toMatchObject({ live: true, hidden: 2 });

  live.emit([{ kind: "message", message: user("u2") }]);
  const carried = store.rows().slice(0, working.length);
  expect(foldOf(carried, "u1")).toMatchObject({ live: false, hidden: 2 });
  expect(carried.every((row, at) => row.kind === "fold" || row === working[at])).toBe(true);

  live.emit([{ kind: "replace", messages: [u1, ...earlier, s1, user("u2"), step("s2", undefined, [{ ...part("s2:tool:0", "s2", "tool", "shell"), status: "running" }])] }]);
  expect(shownTools(store.rows(), "u1")).toHaveLength(7);
  expect(foldOf(store.rows(), "u1")).toMatchObject({ live: false });

  live.emit([{ kind: "message", message: step("s2", "tool-calls", calls("s2", 1)) }, { kind: "message", message: step("s3", undefined, [{ ...part("s3:text:0", "s3"), live: true }]) }]);
  expect(shownTools(store.rows(), "u1")).toHaveLength(7);

  live.emit([{ kind: "message", message: step("s3", "stop", [part("s3:text:0", "s3")]) }]);
  expect(shownTools(store.rows(), "u1")).toEqual([]);
  expect(foldOf(store.rows(), "u1")).toMatchObject({ live: false, open: false });
});

const toolCalls = (messageId: string, tool: string, count: number, status = "completed") =>
  Array.from({ length: count }, (_, at) => ({ ...part(`${messageId}:${tool}:${at}`, messageId, "tool", tool), status }));

test("a live carried turn with one tool group keeps the group and has no fold header", () => {
  const u1 = user("u1");
  const reads = toolCalls("s1", "read", 5).map((call, at) => ({ ...call, status: at < 3 ? "completed" : "running" }));
  const live = source([u1, step("s1", "tool-calls", reads), user("u2"), step("s2", undefined, toolCalls("s2", "shell", 1, "running"))]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  const rows = store.rows().filter((row) => row.turnId === "u1");
  expect(rows.some((row) => row.kind === "fold")).toBe(false);
  expect(rows.find((row) => row.kind === "group")).toMatchObject({ open: true, live: true });
  expect(shownTools(rows, "u1")).toHaveLength(5);
});

test("a live carried turn previews its last group and keeps earlier groups closed", () => {
  const u1 = user("u1");
  const parts = [...toolCalls("s1", "read", 5), ...toolCalls("s1", "shell", 2)];
  const live = source([u1, step("s1", "tool-calls", parts), user("u2"), step("s2", undefined, toolCalls("s2", "shell", 1, "running"))]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  const rows = store.rows().filter((row) => row.turnId === "u1");
  expect(foldOf(rows, "u1")).toMatchObject({ live: false, hidden: 0 });
  expect(rows.flatMap((row) => (row.kind === "group" ? [[row.summary.explored, row.open]] : []))).toEqual([[true, false], [false, true]]);
  expect(shownTools(rows, "u1")).toEqual(["s1:shell:0", "s1:shell:1"]);
});

test("a turn that waits for a permission shows its text and plain call, and works again once answered", () => {
  const read = { ...part("s1:read", "s1", "tool", "read"), status: "running" };
  const live = source([user("u1"), step("s1", undefined, [part("s1:text", "s1"), read])]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  const kinds = () => store.rows().map((row) => row.kind);
  const working = kinds();
  expect(working).toContain("fold");
  expect(working).toContain("group");

  store.holdWork(true);
  expect(kinds().filter((kind) => kind === "fold" || kind === "group")).toEqual([]);
  expect(texts(store.rows()).map((row) => row.partId)).toEqual(["s1:text"]);
  expect(shownTools(store.rows(), "u1")).toEqual(["s1:read"]);
  expect(store.running()).toBe(true);

  live.emit([{ kind: "part", part: { ...read, target: "notes.secret" } }]);
  expect(kinds()).not.toContain("group");
  store.holdWork(false);
  expect(kinds()).toEqual(working);
});

test("opening a whole live turn reveals calls outside the group preview", () => {
  const messages = [user("u1"), step("s1", undefined, toolCalls("s1", "read", 9, "running"))];
  const live = source(messages);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  expect(shownTools(store.rows(), "u1")).toHaveLength(7);
  store.openTurn("u1");
  expect(shownTools(store.rows(), "u1")).toHaveLength(9);

  const reopened = createTranscriptStore(live);
  reopened.load(["g:s1:read:0"]);
  live.emit([{ kind: "busy", busy: true }]);
  expect(shownTools(reopened.rows(), "u1")).toHaveLength(9);
});

test("a turn a prompt cut into folds once the session stops, and a turn that stopped never carries on", () => {
  const live = source([user("u1"), step("s1", "tool-calls", calls("s1", 3)), user("u2")]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  expect(shownTools(store.rows(), "u1")).toHaveLength(3);
  live.emit([{ kind: "busy", busy: false }]);
  expect(shownTools(store.rows(), "u1")).toEqual([]);

  const done = source([user("u1"), step("s1", "stop", [...calls("s1", 3), part("s1:text:3", "s1")]), user("u2")]);
  const stopped = createTranscriptStore(done);
  stopped.load();
  done.emit([{ kind: "busy", busy: true }]);
  expect(shownTools(stopped.rows(), "u1")).toEqual([]);
});

const notice = (id: string, created: number, record: Partial<SyntheticMessage>): MessageShell =>
  ({ id, role: "notice", created, parts: [], notice: JSON.stringify({ role: "synthetic", text: "Details", time: { created }, ...record }) });
const turnsOf = (rows: Row[]) => [...new Set(rows.map((row) => row.turnId))];

test("a notice that came while a step ran is drawn in that step", () => {
  const live = source([user("u"), step("run", "tool-calls", calls("run", 1)), notice("note", 3, { description: "Plugin" }), step("end", "stop", [part("end:text", "end")])]);
  const store = createTranscriptStore(live);
  store.load();
  store.openTurn("u");
  expect(turnsOf(store.rows())).toEqual(["u"]);
  expect(store.rows().map((row) => row.kind)).toEqual(["user", "fold", "tool", "notice", "text", "footer"]);
});

test("a system message shows only when it tells of a move to another folder", () => {
  const system = (id: string, source: string, text: string): MessageShell => ({
    id, role: "notice", created: 3, parts: [],
    notice: JSON.stringify({ role: "system", text, description: `Instructions updated: ${source}`, metadata: { notice: "instructions", instructionSources: [source] }, created: 3 }),
  });
  const rowsWith = (note: MessageShell) => {
    const store = createTranscriptStore(source([user("u"), note, step("end", "stop", [part("end:text", "end")])]));
    store.load();
    store.openTurn("u");
    return store.rows().map((row) => row.kind);
  };
  expect(rowsWith(system("date", "core/date", "Today is Monday"))).not.toContain("notice");
  expect(rowsWith(system("move", "core/environment", "Working directory: /p/other"))).toContain("notice");
});

test("a subagent's report after the answer opens a turn of its own, and the reply joins it", () => {
  useGlobalSessionsStore.getState().upsertSessions([{
    id: "c", projectID: "p", directory: "/p", parentID: "s", title: "Look", cost: 0, time: { created: 5, updated: 9 },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }]);
  const live = source([user("u"), step("run", "stop", [part("run:text", "run")])]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "message", message: notice("done", 9, { description: "Look", metadata: { source: "subagent", childID: "c", state: "completed" } }) }]);
  expect(turnsOf(store.rows())).toEqual(["u", "done"]);
  live.emit([{ kind: "message", message: step("reply", "stop", [part("reply:text", "reply")]) }]);
  expect(store.rows().filter((row) => row.turnId === "done").map((row) => row.kind)).toEqual(["notice", "text", "footer"]);
});

test("a running subagent that no call names has a row until it stops or reports", () => {
  const child = (id: string, created: number, parentID = "s") => ({
    id, projectID: "p", directory: "/p", parentID, title: `Look ${id}`, agent: "general", cost: 0, time: { created, updated: created },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  });
  const status = (id: string, type: "busy" | "idle") => applyGlobalSessionStatusEvents("/p", [{ type: "session.status", properties: { sessionID: id, status: { type } } }]);
  useGlobalSessionsStore.getState().upsertSessions([child("run-a", 6), child("run-b", 5), child("run-other", 5, "elsewhere")]);
  const live = source([user("u"), step("run", "stop", [part("run:text", "run")])]);
  const store = createTranscriptStore(live);
  store.load();
  const drawn = () => store.rows().flatMap((row) => row.kind === "notice" ? [row.messageId] : []);
  expect(drawn()).toEqual([]);
  for (const id of ["run-a", "run-b", "run-other"]) status(id, "busy");
  expect(drawn()).toEqual(["subagent-run:run-b", "subagent-run:run-a"]);
  const listed = (state: "loading" | "ready") => useWorkflowRunsStore.setState({ bySession: { s: { status: state, runs: [] } } });
  listed("loading");
  useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
  expect(drawn()).toEqual([]);
  for (const state of ["ready", "loading"] as const) {
    listed(state);
    expect(drawn()).toEqual(["subagent-run:run-b", "subagent-run:run-a"]);
  }
  status("run-b", "idle");
  expect(drawn()).toEqual(["subagent-run:run-a"]);
  live.emit([{ kind: "message", message: notice("report", 9, { description: "Look", metadata: { source: "subagent", childID: "run-a", state: "completed" } }) }]);
  expect(drawn()).toEqual(["report"]);
  status("run-a", "idle");
  expect(drawn()).toEqual(["report"]);
});

test("the earlier footer comes back once the open session's own record says its prompts are an agent's own", () => {
  const delegated = { ...user("next"), promptOriginSessionId: "lead" };
  const store = createTranscriptStore(source([user("u"), step("run", "stop", [part("run:text", "run")]), delegated, step("reply", "stop", [part("reply:text", "reply")])]));
  store.load();
  const footers = () => store.rows().filter((row) => row.kind === "footer").map((row) => row.turnId);
  expect(footers()).toEqual(["next"]);
  const prompt = () => store.rows().find((row) => row.turnId === "next")?.kind;
  expect(prompt()).toBe("origin");
  useGlobalSessionsStore.getState().upsertSessions([{
    id: "s", projectID: "p", directory: "/p", title: "Own", cost: 0, time: { created: 1, updated: 9 },
    metadata: { openchamber: { kind: "operator-child", parentID: "lead" } },
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  }]);
  expect(footers()).toEqual(["u", "next"]);
  expect(prompt()).toBe("user");
  useGlobalSessionsStore.getState().removeSessions(["s"]);
});

test("a command run from the composer keeps its own row and never takes the working turn", () => {
  const shell: MessageShell = { id: "sh", role: "shell", created: 4, parts: calls("sh", 1) };
  const live = source([user("u"), step("run", undefined, calls("run", 2)), shell]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "busy", busy: true }]);
  expect(shownTools(store.rows(), "sh")).toEqual(["sh:tool:0"]);
  expect(store.rows().find((row) => row.kind === "group")).toMatchObject({ turnId: "u", live: true });
});

test("steps that follow a composer command keep joining the agent's turn", () => {
  const live = source([user("u"), step("s1", "tool-calls", calls("s1", 1)), { id: "sh", role: "shell", created: 4, parts: calls("sh", 1) }]);
  const store = createTranscriptStore(live);
  store.load();
  live.emit([{ kind: "message", message: step("s2", "tool-calls", calls("s2", 1)) }]);
  live.emit([{ kind: "message", message: step("s3", "stop", [part("s3:text", "s3")]) }]);
  expect(texts(store.rows()).map((row) => [row.partId, row.turnId])).toEqual([["s3:text", "u"]]);
});

test("a prompt of comments alone is drawn, and an empty one joins the turn before", () => {
  const empty = (id: string): MessageShell => ({ ...user(id), parts: [] });
  const comment = notice("c", 5, { metadata: { openchamberContext: { kind: "chat-quote", quote: "Quoted", text: "" } } });
  const store = createTranscriptStore(source([user("u1"), comment, empty("u2"), empty("u3")]));
  store.load();
  expect(users(store.rows())).toEqual(["u1", "u2"]);
});

test("an interrupted last turn keeps a single tool visible without a redundant fold", () => {
  const store = createTranscriptStore(source([user("u"), step("run", "tool-calls", calls("run", 1))]));
  store.load();
  expect(foldOf(store.rows(), "u")).toBeUndefined();
  expect(shownTools(store.rows(), "u")).toEqual(["run:tool:0"]);
});

test("a textless prompt retains its real origin link", () => {
  const delegated = { ...user("u2"), parts: [], promptOriginSessionId: "source", promptOriginTitle: "Source session" };
  const store = createTranscriptStore(source([user("u1"), delegated]));
  store.load();
  expect(turnsOf(store.rows())).toEqual(["u1", "u2"]);
  expect(store.rows().find((row) => row.key === "u:u2")).toMatchObject({ kind: "origin", partIds: [], origin: { sessionID: "source", title: "Source session" } });
});

test("a later prompt from another session is a line that never sticks, the chat's first one stays a prompt", () => {
  const sent = (id: string): MessageShell => ({ ...user(id), promptOriginSessionId: "source", promptOriginTitle: "Source session" });
  const live = source([sent("u1"), assistant("a1", [part("a1:text:0", "a1")]), sent("u2"), assistant("a2", [part("a2:text:0", "a2")])]);
  const store = createTranscriptStore(live);
  store.load();
  const kinds = () => store.rows().flatMap((row) => (row.kind === "user" || row.kind === "origin" ? [`${row.kind} ${row.messageId}`] : []));
  expect(kinds()).toEqual(["user u1", "origin u2"]);
  expect(store.sticky()).toEqual([0]);
  expect(store.rowOfMessage("u2")).toBe(store.rows().findIndex((row) => row.key === "u:u2"));
  live.emit([{ kind: "message", message: sent("u3") }]);
  expect(kinds()).toEqual(["user u1", "origin u2", "origin u3"]);
  live.emit([{ kind: "prepend", messages: [user("u0"), sent("u1"), sent("u2")] }]);
  expect(kinds()).toEqual(["user u0", "origin u1", "origin u2"]);
});

test("a turn the server dropped while the link was down stops working once the link is back", async () => {
  const held = opencodeClient.getActiveSessionStatuses;
  let active: Awaited<ReturnType<typeof held>> = { s: { type: "busy" } };
  opencodeClient.getActiveSessionStatuses = async () => active;
  try {
    const live = source([user("u1"), { ...assistant("a1", [part("a1:text:0", "a1")]), completed: undefined, finish: undefined }]);
    const store = createTranscriptStore(live);
    store.load();
    live.emit([{ kind: "busy", busy: true }]);
    await Promise.resolve();
    expect(store.running()).toBe(true);
    active = {};
    notifyStreamGap("host");
    await Promise.resolve();
    await Promise.resolve();
    expect(store.running()).toBe(false);
    expect(store.idleOnServer()).toBe(true);
  } finally {
    opencodeClient.getActiveSessionStatuses = held;
  }
});

const leadRecord = (published: { shared?: true } = {}) => useGlobalSessionsStore.getState().upsertSessions([{
  id: "s", projectID: "p", directory: "/p", title: "Lead", cost: 0, time: { created: 1, updated: 9 },
  metadata: { openchamber: { lead: { at: 1 }, leadPublished: published } },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
}]);
const wake = (id: string, created: number) => notice(id, created, { description: "Worker", metadata: { source: "openchamber-session" } });
const answered = (id: string) => step(id, "stop", [part(`${id}:text`, id)]);
const drawnTexts = (rows: Row[]) => texts(rows).map((row) => row.partId);

test("a lead's Chat hides woken work, keeps published replies, and Activity shows everything", () => {
  leadRecord({ shared: true });
  leadActivity.set(null);
  const live = source([user("u"), answered("reply"), wake("w1", 4), answered("hidden"), wake("w2", 5), answered("shared")]);
  const store = createTranscriptStore(live);
  store.load();
  expect(drawnTexts(store.rows())).toEqual(["reply:text", "shared:text"]);
  expect(store.rows().some((row) => row.kind === "notice")).toBe(false);
  expect(store.lead()).toEqual({ background: true, hasHuman: true });

  leadActivity.set(leadKeyOf("s"));
  expect(drawnTexts(store.rows())).toEqual(["reply:text", "hidden:text", "shared:text"]);
  expect(store.lead()).toBe(null);

  leadActivity.set(null);
  expect(drawnTexts(store.rows())).toEqual(["reply:text", "shared:text"]);
});

test("a lead's Chat hides a scheduled prompt with its work, and Activity shows both", () => {
  leadRecord();
  leadActivity.set(null);
  const store = createTranscriptStore(source([user("u"), answered("reply"), { ...user("planned"), scheduled: true }, answered("hidden"), user("u2"), answered("next")]));
  store.load();
  expect(users(store.rows())).toEqual(["u", "u2"]);
  expect(drawnTexts(store.rows())).toEqual(["reply:text", "next:text"]);

  leadActivity.set(leadKeyOf("s"));
  expect(users(store.rows())).toEqual(["u", "planned", "u2"]);
  expect(drawnTexts(store.rows())).toEqual(["reply:text", "hidden:text", "next:text"]);
  leadActivity.set(null);
});

test("a lead's Chat hides a scheduled prompt that waits behind running work, but not the user's own", () => {
  leadRecord();
  leadActivity.set(null);
  const store = createTranscriptStore(source([user("u"), answered("reply")]));
  store.load();
  const waiting = (id: string, scheduled: boolean) => ({ id, text: id, created: 7, steer: false, delivered: false, files: [], scheduled });
  syncInboxPrompts("s", [waiting("queued-plan", true), waiting("queued-mine", false)]);
  expect(users(store.rows())).toEqual(["u", "queued-mine"]);

  leadActivity.set(leadKeyOf("s"));
  expect(users(store.rows())).toEqual(["u", "queued-plan", "queued-mine"]);
  leadActivity.set(null);
  syncInboxPrompts("s", []);
});

test("a lead's Chat stays still while woken work streams, and follows the next prompt", () => {
  leadRecord();
  leadActivity.set(null);
  const live = source([user("u"), answered("reply")]);
  const store = createTranscriptStore(live);
  store.load();
  const before = store.rows();
  live.emit([{ kind: "message", message: wake("w", 4) }, { kind: "busy", busy: true }]);
  live.emit([{ kind: "message", message: step("work", undefined, calls("work", 1)) }]);
  live.emit([{ kind: "part", part: { ...part("work:text", "work"), live: true } }]);
  expect(store.rows().map((row) => row.key)).toEqual(before.map((row) => row.key));
  expect(store.running()).toBe(true);
  expect(store.lead()).toEqual({ background: true, hasHuman: true });

  live.emit([{ kind: "message", message: user("u2") }, { kind: "message", message: step("next", undefined, [{ ...part("next:text", "next"), live: true }]) }]);
  expect(users(store.rows())).toEqual(["u", "u2"]);
  expect(drawnTexts(store.rows())).toEqual(["reply:text", "next:text"]);
  expect(store.lead()).toEqual({ background: false, hasHuman: true });
});

test("a lead's Chat without a message of the user keeps the loaded history for paging", () => {
  leadRecord();
  leadActivity.set(null);
  const store = createTranscriptStore(source([wake("w", 1), answered("work")]));
  store.load();
  expect(store.rows()).toEqual([]);
  expect(store.hasMessages()).toBe(true);
  expect(store.firstMessageId()).toBe("w");
  expect(store.lead()).toEqual({ background: true, hasHuman: false });
});

test("a lead's Chat learns that hidden work ended although no row changed", () => {
  leadRecord();
  leadActivity.set(null);
  const live = source([user("u"), answered("reply"), wake("w", 4), { ...step("work", undefined, calls("work", 1)), completed: undefined }]);
  const store = createTranscriptStore(live);
  store.load();
  const open = computed(() => {
    store.rows();
    const last = store.lastConversationMessage();
    return last?.role === "assistant" && last.completed == null;
  });
  expect(open()).toBe(true);
  const before = store.rows();
  live.emit([{ kind: "message", message: { ...answered("work"), completed: 9 } }]);
  expect(store.rows()).toBe(before);
  expect(open()).toBe(false);
});

test("a lead's Chat marks only the prompts it shows, while the Timeline keeps every prompt", () => {
  leadRecord();
  leadActivity.set(null);
  const nightly = { ...user("nightly"), scheduled: true };
  const live = source([user("u"), answered("reply"), nightly, answered("hidden"), user("u2"), answered("next")]);
  const store = createTranscriptStore(live);
  store.load();
  const ids = (prompts: readonly { id: string }[]) => prompts.map((prompt) => prompt.id);
  expect(ids(store.shownPromptPreviews())).toEqual(["u", "u2"]);
  expect(ids(store.promptPreviews())).toEqual(["u", "nightly", "u2"]);

  leadActivity.set(leadKeyOf("s"));
  expect(ids(store.shownPromptPreviews())).toEqual(["u", "nightly", "u2"]);

  leadActivity.set(null);
  expect(ids(store.shownPromptPreviews())).toEqual(["u", "u2"]);
  live.emit([{ kind: "message", message: { ...user("later"), scheduled: true } }]);
  expect(ids(store.shownPromptPreviews())).toEqual(["u", "u2"]);
  expect(ids(store.promptPreviews())).toEqual(["u", "nightly", "u2", "later"]);
  live.emit([{ kind: "message", message: user("u3") }]);
  expect(ids(store.shownPromptPreviews())).toEqual(["u", "u2", "u3"]);
});

for (const listed of [true, false]) test(`a chat opened in the middle of a silent command ${listed ? "shows its running work once the server lists it" : "stays idle when the server does not list it"}`, async () => {
  const read = opencodeClient.getActiveSessionStatuses;
  opencodeClient.getActiveSessionStatuses = async () => listed ? { s: { type: "busy" } } : {};
  try {
    const running = { ...assistant("reply", [part("note", "reply"), { ...part("call", "reply", "tool", "shell"), status: "running", live: true }]), completed: undefined, finish: undefined };
    const live = source([user("question"), running]);
    const store = createTranscriptStore({ ...live, busy: () => true });
    store.load();
    expect(store.busy()).toBe(false);
    for (let turn = 0; turn < 5; turn += 1) await Promise.resolve();
    expect(store.busy()).toBe(listed);
    expect(fold(store.rows())?.live === true).toBe(listed);
    live.emit([{ kind: "busy", busy: false }]);
    expect(store.busy()).toBe(false);
  } finally {
    opencodeClient.getActiveSessionStatuses = read;
  }
});

const waitingPage = (id: string) => ({ ...part(id, "page-reply", "tool", "openchamber_render"), status: "running" });
const waits = (rows: Row[]) => rows.flatMap((row) => (row.kind === "page" ? [row.waits] : []));

test("a page of hidden work waits for an answer only while its own reply runs", () => {
  leadRecord();
  leadActivity.set(null);
  const read = NativeTranscript.toolState;
  const input = { action: "render.page", parameters: { title: "Day", ui: "root = Stack([q])\nq = Text(\"Which day?\")", awaitAnswer: true } };
  NativeTranscript.toolState = (id) => (id === "page" ? JSON.stringify({ callID: "call", input }) : null);
  try {
    const live = source([user("u"), answered("reply")]);
    const store = createTranscriptStore(live);
    store.load();
    live.emit([{ kind: "message", message: wake("w1", 4) }, { kind: "busy", busy: true }, { kind: "message", message: { ...step("page-reply", undefined, [waitingPage("page")]), completed: undefined } }]);
    expect(waits(store.rows())).toEqual([true]);
    live.emit([{ kind: "busy", busy: false }]);
    expect(waits(store.rows())).toEqual([false]);
    live.emit([{ kind: "message", message: wake("w2", 5) }, { kind: "busy", busy: true }, { kind: "message", message: step("later", undefined, calls("later", 1)) }]);
    expect(waits(store.rows())).toEqual([false]);
  } finally {
    NativeTranscript.toolState = read;
  }
});

for (const woken of [true, false]) test(`a page left by a dead server stays unanswered ${woken ? "when a wake starts new work in a lead's Chat" : "when a prompt starts new work"}`, async () => {
  leadRecord();
  if (!woken) useGlobalSessionsStore.getState().upsertSessions([{ ...useGlobalSessionsStore.getState().entityById.get("s")!, metadata: {} }]);
  leadActivity.set(null);
  const read = NativeTranscript.toolState;
  const statuses = opencodeClient.getActiveSessionStatuses;
  const input = { action: "render.page", parameters: { title: "Day", ui: "root = Stack([q])\nq = Text(\"Which day?\")", awaitAnswer: true } };
  NativeTranscript.toolState = (id) => (id === "page" ? JSON.stringify({ callID: "call", input }) : null);
  let listed = true;
  opencodeClient.getActiveSessionStatuses = async () => listed ? { s: { type: "busy" } } : {};
  const settle = async () => { for (let turn = 0; turn < 5; turn += 1) await Promise.resolve(); };
  try {
    const live = source([user("u"), answered("reply")]);
    const store = createTranscriptStore(live);
    store.load();
    live.emit([{ kind: "message", message: woken ? wake("w1", 4) : user("u1") }, { kind: "busy", busy: true }]);
    live.emit([{ kind: "message", message: step("page-reply", undefined, [waitingPage("page")]) }]);
    await settle();
    expect(waits(store.rows())).toEqual([true]);
    listed = false;
    live.emit([{ kind: "busy", busy: true }]);
    await settle();
    expect(waits(store.rows())).toEqual([false]);
    listed = true;
    live.emit([{ kind: "message", message: woken ? wake("w2", 5) : user("u2") }]);
    expect(waits(store.rows())).toEqual([false]);
    await settle();
    expect(waits(store.rows())).toEqual([false]);
    live.emit([{ kind: "message", message: step("later", undefined, calls("later", 1)) }]);
    expect(waits(store.rows())).toEqual([false]);
  } finally {
    NativeTranscript.toolState = read;
    opencodeClient.getActiveSessionStatuses = statuses;
  }
});

test("a waiting page stops waiting when a delivered wake follows it, not a queued one", () => {
  leadRecord();
  leadActivity.set(null);
  const read = NativeTranscript.toolState;
  const input = { action: "render.page", parameters: { title: "Day", ui: "root = Stack([q])\nq = Text(\"Which day?\")", awaitAnswer: true } };
  NativeTranscript.toolState = (id) => (id === "page" ? JSON.stringify({ callID: "call", input }) : null);
  try {
    const live = source([user("u"), answered("reply")]);
    const store = createTranscriptStore(live);
    store.load();
    live.emit([{ kind: "message", message: wake("w1", 4) }, { kind: "busy", busy: true }, { kind: "message", message: step("page-reply", undefined, [waitingPage("page")]) }]);
    live.emit([{ kind: "message", message: { ...wake("w2", 5), waiting: true } }]);
    expect(waits(store.rows())).toEqual([true]);
    live.emit([{ kind: "message", message: wake("w2", 5) }]);
    expect(waits(store.rows())).toEqual([false]);
  } finally {
    NativeTranscript.toolState = read;
  }
});
