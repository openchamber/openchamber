import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";
import type { FormRequest } from "@/lib/opencode/model";

import { formsHoldTurn, statusSource } from "../../src/app/chat/assistant-status";

const picked = { providerId: "openai", modelId: "gpt-5" };
const prompt = (id: string): MessageShell => ({ id, role: "user", created: 1, parts: [] });
const reply = (id: string, fields: Partial<MessageShell> = {}): MessageShell => ({
  id, role: "assistant", created: 2, providerId: "anthropic", modelId: "claude", parts: [], ...fields,
});
const compaction = (status: string): MessageShell => ({
  id: `c-${status}`, role: "notice", created: 3, parts: [], notice: JSON.stringify({ role: "compaction", status }),
});

test("the status names the answering model, and the picked one once a newer prompt waits", () => {
  const writes = { providerId: "anthropic", modelId: "claude" };
  expect(statusSource([prompt("u"), reply("a")], picked).model).toEqual(writes);
  expect(statusSource([prompt("u"), reply("a", { completed: 3 })], picked).model).toEqual(writes);
  expect(statusSource([prompt("u"), reply("a", { completed: 3 }), prompt("u2")], picked).model).toEqual(picked);
});

test("a running compaction names no model, a finished one does", () => {
  expect(statusSource([reply("a", { completed: 3 }), compaction("running")], picked).model).toBe(null);
  expect(statusSource([reply("a", { completed: 3 }), compaction("completed")], picked).model?.modelId).toBe("claude");
});

test("a question holds the turn until its call has ended", () => {
  const form: FormRequest = { id: "f", sessionID: "s", title: "", fields: [], mode: "form", metadata: { tool: { messageID: "a", id: "call" } } };
  const part: PartShell = { id: "call", messageId: "a", kind: "tool", tool: "question", status: "completed", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false };
  expect(formsHoldTurn([form], [], "s")).toBe(true);
  expect(formsHoldTurn([form], [reply("a", { parts: [part] })], "s")).toBe(false);
  expect(formsHoldTurn([], [], "s")).toBe(false);
});
