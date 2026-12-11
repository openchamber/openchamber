import { describe, expect, test } from "bun:test";
import * as sends from "@/lib/unconfirmedSends";
import { getSafeSessionStorage, listStorageKeys } from "@/stores/utils/safeStorage";

// Neither runtime has navigator.locks here, so the module keeps its records in session
// storage and recovers without page locks. Ids and page ids hold Date.now and random
// parts, so stored records are recorded without them, and server calls are sorted
// because the order records come back in is the storage's key order.
const storage = getSafeSessionStorage();
const keys = () => listStorageKeys(storage).filter((key) => key.startsWith(sends.UNCONFIRMED_SEND_KEY_PREFIX));
const clear = () => { for (const key of keys()) storage.removeItem(key); };
const stored = () => keys().map((key) => {
  const { id, pageId, ...rest } = JSON.parse(storage.getItem(key) ?? "null");
  return rest;
});
const record = (runtimeKey, change = {}) => ({
  id: `dead-page-${runtimeKey}-${change.messageId ?? "x"}`, pageId: "dead-page",
  identity: { runtimeKey, directory: "/repo", sessionId: "ses_existing" },
  text: "the prompt", confirmedMentions: ["src/a.ts"], attachmentNames: [],
  sessionId: "ses_existing", messageId: null, left: false, chatDirectory: null,
  textReturned: false, orphanSeen: false, ...change,
});
const put = (entry) => storage.setItem(`${sends.UNCONFIRMED_SEND_KEY_PREFIX}${entry.id}`, JSON.stringify(entry));
const recoverInto = async (runtimeKey, server, shown = null) => {
  const restored = [];
  const discarded = [];
  await sends.recoverUnconfirmedSends(runtimeKey, {
    shown: () => shown,
    restore: (target, text, mentions) => restored.push({ target, text, mentions: [...mentions] }),
    discardDraft: (id) => discarded.push(id),
  }, server);
  return { restored, discarded, left: stored() };
};
const fakeServer = ({ sessions = {}, messages = [] } = {}) => {
  const calls = [];
  return { calls, server: {
    isCurrent: () => true,
    ready: async () => { calls.push("ready"); },
    sessionDirectory: async (id) => { calls.push(`session ${id}`); return sessions[id] ?? null; },
    hasMessage: async (id, messageId, directory) => { calls.push(`message ${id} ${messageId} ${directory}`); return messages.includes(messageId); },
    hasSessionsIn: async () => false,
    deleteChatDirectory: async (directory) => { calls.push(`delete ${directory}`); },
  } };
};

describe("lib/unconfirmedSends", () => {
  test("exports", () => {
    expect(Object.keys(sends).sort());
  });

  test("a draft is restored into the shown draft of its folder, or a new chat there", () => {
    const target = { runtimeKey: "r", directory: "/repo", sessionId: "draft:w1" };
    expect(sends.draftRestoreTarget({ ...target, sessionId: "ses_1" }, null));
    expect(sends.draftRestoreTarget(target, null));
    expect(sends.draftRestoreTarget(target, { runtimeKey: "r", directory: "/repo", sessionId: "draft:w2" }));
    expect(sends.draftRestoreTarget(target, { runtimeKey: "r", directory: "/other", sessionId: null }));
    expect(sends.draftRestoreTarget(target, { runtimeKey: "r", directory: "/repo", sessionId: "ses_1" }));
  });

  test("a tracked send records its progress and leaves on settle", () => {
    clear();
    const sent = sends.trackUnconfirmedSend({ identity: { runtimeKey: "track", directory: "/repo", sessionId: null }, text: "hello", confirmedMentions: new Set(["a.ts"]), attachmentNames: ["shot.png"] });
    expect(stored());
    sent.progress.sessionMinted("ses_new", "/chats/one");
    sent.progress.messageMinted("msg_1");
    expect(stored());
    sent.settle();
    expect(stored());
    sent.progress.requestLeaving();
    sent.settle();
    expect(stored());
  });

  test("a send that never left comes back without the server", async () => {
    clear();
    put(record("stay"));
    const { server, calls } = fakeServer();
    expect([await recoverInto("stay", server), calls]);
  });

  test("a send that left is dropped when the server has it and restored when not", async () => {
    clear();
    put(record("left", { left: true, messageId: "msg_have" }));
    put(record("left", { left: true, messageId: "msg_lost" }));
    const { server, calls } = fakeServer({ messages: ["msg_have"] });
    expect([await recoverInto("left", server), [...calls].sort()]);
  });

  test("a new chat's send moves into the session the server made", async () => {
    clear();
    put(record("minted", { identity: { runtimeKey: "minted", directory: "/repo", sessionId: "draft:w1" }, left: true, messageId: "msg_lost", sessionId: "ses_made" }));
    const { server, calls } = fakeServer({ sessions: { ses_made: "/repo/sub" } });
    expect([await recoverInto("minted", server, { runtimeKey: "minted", directory: "/repo", sessionId: "draft:w9" }), calls]);
  });
});
