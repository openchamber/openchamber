import { expect, test } from "nsh/test";

import { opencodeClient } from "@/lib/opencode/client";
import type { Session, SyntheticMessage } from "@/lib/opencode/model";
import { useInputStore } from "@/sync/input-store";

import { restoreReverted, revertToPrompt } from "../../src/app/chat/rewind";

const real = { getSession: opencodeClient.getSession, listSessionsPage: opencodeClient.listSessionsPage, clearRevert: opencodeClient.clearRevert };
const session = (id: string, revert?: Session["revert"], parentID?: string): Session => ({
  id, parentID, revert, title: id, directory: "/repo", projectID: "project", version: "1", time: { created: 1, updated: 1 },
});

test("undoing a rewind of the conversation alone leaves a subagent's file rewind staged", async () => {
  const cleared: string[] = [];
  const conversation = { messageID: "msg_1", partID: "openchamber:conversation-revert:v1" };
  let staged: Session["revert"] = conversation;
  opencodeClient.getSession = async (id) => session(id, staged);
  opencodeClient.listSessionsPage = async (input) => ({
    sessions: input?.parentID === "ses_parent" ? [session("ses_child", { messageID: "msg_2", snapshot: "before" }, "ses_parent")] : [],
    cursor: {},
  });
  opencodeClient.clearRevert = async (id) => { cleared.push(id); };
  const { fetch } = globalThis;
  globalThis.fetch = async (input) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("/revert/conversation-only")) return new Response("{}", { status: 404 });
    staged = undefined;
    return Response.json({ data: conversation });
  };
  try {
    await restoreReverted("ses_parent", "/repo", () => true);
    expect(staged).toBeUndefined();
    expect(cleared).toEqual([]);
  } finally {
    Object.assign(opencodeClient, real);
    globalThis.fetch = fetch;
  }
});

test("redo keeps a rewind of the conversation alone off the files", async () => {
  const held = { ...real, getSessionMessage: opencodeClient.getSessionMessage, getSessionMessages: opencodeClient.getSessionMessages,
    getActiveSessionStatuses: opencodeClient.getActiveSessionStatuses, stageRevert: opencodeClient.stageRevert };
  const prompt = (id: string, created: number) => ({ info: { id, sessionID: "ses_parent", role: "user" as const, time: { created } }, parts: [] });
  const prompts = [prompt("msg_2", 2), prompt("msg_1", 1)];
  const staged: string[] = [];
  opencodeClient.getSession = async (id) => session(id, { messageID: "msg_1", partID: "openchamber:conversation-revert:v1" });
  opencodeClient.listSessionsPage = async () => ({ sessions: [], cursor: {} });
  opencodeClient.getSessionMessage = async () => prompts[0];
  opencodeClient.getSessionMessages = async () => ({ items: prompts, cursor: {} });
  opencodeClient.getActiveSessionStatuses = async () => ({});
  opencodeClient.stageRevert = async (_id, messageID) => { staged.push(`files:${messageID}`); return { messageID }; };
  const { fetch } = globalThis;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("/revert/conversation-only")) return new Response("{}", { status: 404 });
    const body = input instanceof Request ? await input.text() : String(init?.body);
    staged.push(`conversation:${JSON.parse(body).messageID}`);
    return Response.json({ data: { messageID: "msg_2", partID: "openchamber:conversation-revert:v1" } });
  };
  try {
    const result = await revertToPrompt("ses_parent", "msg_2", "/repo", true, false, () => true, "msg_1");
    expect(result.filesUnchanged).toBe(false);
    expect(staged).toEqual(["conversation:msg_2"]);
  } finally {
    Object.assign(opencodeClient, held);
    globalThis.fetch = fetch;
  }
});

test("a rewind with files takes a subagent back to its first prompt after the cut, past the newest page of its history", async () => {
  const held = { ...real, getSessionMessage: opencodeClient.getSessionMessage, getSessionMessages: opencodeClient.getSessionMessages,
    getActiveSessionStatuses: opencodeClient.getActiveSessionStatuses, stageRevert: opencodeClient.stageRevert,
    readRevertRestorePaths: opencodeClient.readRevertRestorePaths };
  const user = (sessionID: string, id: string, created: number) => ({ info: { id, sessionID, role: "user" as const, time: { created } }, parts: [] });
  const context = { info: { id: "child_context", sessionID: "ses_child", role: "synthetic" as const, text: "context", time: { created: 11 } }, parts: [] };
  const target = user("ses_parent", "msg_parent", 10);
  const newest = [user("ses_child", "child_late", 30), user("ses_child", "child_later", 25)];
  const older = [user("ses_child", "child_first", 12), context, user("ses_child", "child_before", 5)];
  const staged: string[] = [];
  opencodeClient.getSession = async (id) => session(id);
  opencodeClient.listSessionsPage = async (input) => ({
    sessions: input?.parentID === "ses_parent" ? [session("ses_child", undefined, "ses_parent")] : [],
    cursor: {},
  });
  opencodeClient.getSessionMessage = async () => target;
  opencodeClient.getSessionMessages = async (id, options) => {
    if (id === "ses_parent") return { items: [target], cursor: {} };
    return options?.cursor === "older" ? { items: older, cursor: {} } : { items: newest, cursor: { next: "older" } };
  };
  opencodeClient.getActiveSessionStatuses = async () => ({});
  opencodeClient.readRevertRestorePaths = async () => ({ directory: "/repo", files: [] });
  opencodeClient.stageRevert = async (id, messageID) => {
    staged.push(`${id}:${messageID}`);
    return { messageID, snapshot: "before", files: [{ file: "a.ts", status: "modified", additions: 1, deletions: 0, patch: "" }] };
  };
  const { fetch } = globalThis;
  globalThis.fetch = async () => new Response("{}");
  try {
    await revertToPrompt("ses_parent", "msg_parent", "/repo", true, false, () => true);
    expect(staged).toEqual(["ses_child:child_context", "ses_parent:msg_parent"]);
  } finally {
    Object.assign(opencodeClient, held);
    globalThis.fetch = fetch;
  }
});

test("a rewind to a subagent's run cuts before the run and leaves the composer alone", async () => {
  const held = { ...real, getSessionMessage: opencodeClient.getSessionMessage, getSessionMessages: opencodeClient.getSessionMessages,
    getActiveSessionStatuses: opencodeClient.getActiveSessionStatuses };
  const run = (metadata: SyntheticMessage["metadata"]) => ({
    info: { id: "msg_run", sessionID: "ses_parent", role: "synthetic" as const, time: { created: 5 }, text: "Done", metadata }, parts: [],
  });
  let target = run({ source: "subagent", childID: "ses_child", state: "completed" });
  const staged: string[] = [];
  opencodeClient.getSession = async (id) => session(id);
  opencodeClient.listSessionsPage = async () => ({ sessions: [], cursor: {} });
  opencodeClient.getSessionMessage = async () => target;
  opencodeClient.getSessionMessages = async () => ({ items: [target], cursor: {} });
  opencodeClient.getActiveSessionStatuses = async () => ({});
  const { fetch } = globalThis;
  globalThis.fetch = async (input, init) => {
    const url = String(input instanceof Request ? input.url : input);
    if (!url.includes("/revert/conversation-only")) return new Response("{}", { status: 404 });
    staged.push(JSON.parse(input instanceof Request ? await input.text() : String(init?.body)).messageID);
    return Response.json({ data: { messageID: "msg_run", partID: "openchamber:conversation-revert:v1" } });
  };
  useInputStore.setState({ pendingComposerRestore: null });
  try {
    expect(await revertToPrompt("ses_parent", "msg_run", "/repo", false, false, () => true)).toEqual({ filesUnchanged: false, text: "" });
    expect(staged).toEqual(["msg_run"]);
    expect(useInputStore.getState().pendingComposerRestore).toBeNull();
    target = run({ source: "other" });
    await expect(revertToPrompt("ses_parent", "msg_run", "/repo", false, false, () => true)).rejects.toThrow("not a prompt");
  } finally {
    Object.assign(opencodeClient, held);
    globalThis.fetch = fetch;
  }
});
