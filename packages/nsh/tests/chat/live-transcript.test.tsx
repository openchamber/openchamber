import { expect, test } from "nsh/test";
import type { MessageShell, PartShell, SessionShell, TranscriptChange } from "openchamber-native";

import type { Row } from "../../src/chat/rows";
import { createTranscriptStore } from "../../src/stores/transcript";
import type { TranscriptMessage, TranscriptSource } from "../../src/sources/transcript-source";

const session: SessionShell = { id: "s", title: "t", directory: "/p", messages: 0, parts: 0 };

function part(id: string, messageId: string, kind = "text", tool?: string): PartShell {
  return { id, messageId, kind, tool, additions: 0, deletions: 0, hasDiff: false, size: 0, live: false };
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
  const target = part("first-tool", "first-answer", "tool", "bash");
  live.emit([{ kind: "replace", messages: [
    user("first-question"), assistant("first-answer", [target]),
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
  const a1 = assistant("a1", [part("a1:tool:0", "a1", "tool", "bash"), part("a1:text:1", "a1")]);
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

  live.emit([{ kind: "replace", messages: [u1, a1, u2, a2] }, { kind: "busy", busy: false }]);

  expect(users(store.rows())).toEqual(["u1", "u2"]);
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

test("a new turn and a part change splice only what they changed", () => {
  const u1 = user("u1");
  const a1 = assistant("a1", [part("a1:text:0", "a1")]);
  const live = source([u1, a1]);
  const store = createTranscriptStore(live);
  store.load();
  const before = store.list();
  const kept = store.rows()[0];

  const u2 = user("u2");
  live.emit([{ kind: "message", message: u2 }, { kind: "message", message: assistant("a2", [part("a2:tool:0", "a2", "tool", "bash")]) }]);

  const after = store.list();
  expect(after.spliceFrom?.(before)).toEqual([before.length, 0, after.length - before.length]);
  expect(store.rows()[0]).toBe(kept);
  expect(users(store.rows())).toEqual(["u1", "u2"]);
  expect(store.sticky()).toEqual([0, before.length]);

  live.emit([{ kind: "part", part: { ...part("a2:tool:0", "a2", "tool", "bash"), status: "running" } }]);
  expect(store.list()).toBe(after);

  live.emit([{ kind: "busy", busy: true }]);
  expect(store.list().spliceFrom?.(after)?.[0]).toBeGreaterThanOrEqual(before.length);
  expect(store.list().spliceFrom?.(before)).toBe(undefined);
  expect(store.rows()[0]).toBe(kept);
});
