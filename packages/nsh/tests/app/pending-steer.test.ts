import { afterEach, beforeEach, expect, test } from "nsh/test";

import { createChatDraftIdentity } from "@/lib/chatDraftPersistence";
import { OpencodeApiError, opencodeClient } from "@/lib/opencode/client";
import { useMessageQueueStore } from "@/stores/messageQueueStore";

import { opencodeInbox } from "../../src/app/chat/inbox-withdrawal";
import { pendingSteerOf } from "../../src/app/chat/pending-steer";
import { useReturnedPrompts } from "../../src/app/composer/returned-prompts";
import { syncInboxPrompts, waitingPromptText } from "../../src/chat/pending-prompts";
import { getRuntimeApiBaseUrl, getRuntimeKey, switchRuntimeEndpoint } from "../../src/state/runtime-switch";

const SESSION = "ses_steer";
const PROMPT = { id: "msg_steer", text: "Also check the tests", created: 1, steer: true, delivered: false, files: [] };
const client = { inbox: opencodeClient.getSessionInbox, session: opencodeClient.getSession };
const inbox = { ...opencodeInbox };
const queue = useMessageQueueStore.getState().addToQueue;

let cancelled: string[] = [];
let returned: string[] = [];
let queued: string[] = [];
let delivered = false;

useReturnedPrompts({ shown: () => null, recover: (identity, text) => { returned.push(`${identity.sessionId}:${text}`); }, focus: () => undefined });

beforeEach(() => {
  cancelled = []; returned = []; queued = []; delivered = false;
  syncInboxPrompts(SESSION, [PROMPT]);
  opencodeClient.getSessionInbox = async () => [
    { info: { id: "msg_other", sessionID: SESSION, role: "synthetic", time: { created: 1 }, text: "Selected file" }, parts: null },
    { info: { id: PROMPT.id, sessionID: SESSION, role: "user", time: { created: 1 } },
      parts: [{ id: "part", sessionID: SESSION, messageID: PROMPT.id, type: "text", text: PROMPT.text }] },
  ];
  opencodeClient.getSession = async (id) => ({
    id, title: id, directory: "/repo", projectID: "project", version: "1", time: { created: 1, updated: 1 },
    model: { providerID: "provider", id: "model" },
  });
  opencodeInbox.cancelInboxItem = async (_session, id) => { cancelled.push(id); };
  opencodeInbox.getSessionMessage = async (sessionID, id) => {
    if (delivered) return { info: { id, sessionID, role: "user", time: { created: 1 } }, parts: [] };
    throw new OpencodeApiError("session.message.get", "gone", { status: 404 });
  };
  useMessageQueueStore.setState({ addToQueue: async (target, message) => { queued.push(`${target.sessionId}:${message.content}:${message.sendConfig?.modelID}:${message.context?.length}`); } });
});

afterEach(() => {
  syncInboxPrompts(SESSION, []);
  opencodeClient.getSessionInbox = client.inbox;
  opencodeClient.getSession = client.session;
  Object.assign(opencodeInbox, inbox);
  useMessageQueueStore.setState({ addToQueue: queue });
});

test("copying a waiting message reads the text it was sent with", () => {
  expect(waitingPromptText(PROMPT.id)).toBe(PROMPT.text);
  syncInboxPrompts(SESSION, []);
  expect(waitingPromptText(PROMPT.id)).toBeNull();
});

test("editing takes the message and its context back into its own session's field", async () => {
  await pendingSteerOf(SESSION, "/repo", PROMPT.id)?.run("edit");
  expect(cancelled).toEqual([PROMPT.id, "msg_other"]);
  expect(returned).toEqual([`${SESSION}:${PROMPT.text}`]);
  expect(queued).toEqual([]);
});

test("sending after the reply moves the message into the queue", async () => {
  await pendingSteerOf(SESSION, "/repo", PROMPT.id)?.run("queue");
  expect(queued).toEqual([`${SESSION}:${PROMPT.text}:model:1`]);
  expect(returned).toEqual([]);
});

test("deleting keeps nothing", async () => {
  await pendingSteerOf(SESSION, "/repo", PROMPT.id)?.run("delete");
  expect(cancelled).toEqual([PROMPT.id, "msg_other"]);
  expect([...returned, ...queued]).toEqual([]);
});

test("a message the agent took meanwhile is neither restored nor queued", async () => {
  delivered = true;
  await pendingSteerOf(SESSION, "/repo", PROMPT.id)?.run("edit");
  expect(cancelled).toEqual([PROMPT.id]);
  expect([...returned, ...queued]).toEqual([]);
});

test("an unconfirmed withdrawal gives the text back and does not queue it", async () => {
  opencodeInbox.getSessionMessage = async () => { throw new Error("offline"); };
  await pendingSteerOf(SESSION, "/repo", PROMPT.id)?.run("queue");
  expect(returned).toEqual([`${SESSION}:${PROMPT.text}`]);
  expect(queued).toEqual([]);
});

test("a second action does nothing while the first one runs", async () => {
  const steer = pendingSteerOf(SESSION, "/repo", PROMPT.id);
  const first = steer?.run("edit");
  expect(steer?.pending).toBe(true);
  await Promise.all([first, steer?.run("delete")]);
  expect(returned).toEqual([`${SESSION}:${PROMPT.text}`]);
  expect(steer?.pending).toBe(false);
});

test("switching servers while the message is taken back keeps its text for its own chat", async () => {
  const before = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
  opencodeInbox.cancelInboxItem = async () => { switchRuntimeEndpoint({ apiBaseUrl: "http://second.test:3000", runtimeKey: "second" }); };
  try {
    await pendingSteerOf(SESSION, "/repo", PROMPT.id)?.run("queue");
    expect(returned).toEqual([`${SESSION}:${PROMPT.text}`]);
    expect(queued).toEqual([]);
  } finally {
    switchRuntimeEndpoint(before);
  }
});

test("with two chats on screen the one the message came from takes it and the focus", async () => {
  const taken: string[] = [];
  const focused = Promise.withResolvers<void>();
  useReturnedPrompts({
    shown: () => createChatDraftIdentity(getRuntimeKey(), "/repo", "ses_side"),
    recover: (_identity, text) => { taken.push(text); }, focus: focused.resolve,
  });
  await pendingSteerOf("ses_side", "/repo", PROMPT.id)?.run("edit");
  await focused.promise;
  expect(taken).toEqual([PROMPT.text]);
  expect(returned).toEqual([]);
});
