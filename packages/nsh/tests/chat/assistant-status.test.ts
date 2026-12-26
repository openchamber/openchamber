import { signal } from "nsh";
import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";
import { formatAgentStatus } from "@/lib/agentStatus";
import type { FormRequest } from "@/lib/opencode/model";
import { useMcpConfigStore } from "@/stores/useMcpConfigStore";

import { createAssistantStatus, formsHoldTurn, statusSource } from "../../src/app/chat/assistant-status";
import { translate } from "../../src/lib/i18n";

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

test("a growing reply reads each notice before it once, and a compaction that changes again", () => {
  let reads = 0;
  const counted = (id: string, role: MessageShell["role"], notice: { role: string; text?: string }): MessageShell => ({
    id, role, created: 1, parts: [], get notice() { reads += 1; return JSON.stringify(notice); },
  });
  const before = [counted("n", "notice", { role: "synthetic", text: "note" }), counted("i", "idle", { role: "idle" }), prompt("u")];
  for (let step = 0; step < 5; step += 1) expect(statusSource([...before, reply("a")], picked).model?.modelId).toBe("claude");
  expect(reads).toBe(1);
  expect(statusSource([...before, reply("a"), compaction("running")], picked).model).toBe(null);
  expect(statusSource([...before, reply("a"), compaction("completed")], picked).model?.modelId).toBe("claude");
  expect(reads).toBe(1);
});

test("a question holds the turn until its call has ended", () => {
  const form: FormRequest = { id: "f", sessionID: "s", title: "", fields: [], mode: "form", metadata: { tool: { messageID: "a", id: "call" } } };
  const part: PartShell = { id: "call", messageId: "a", kind: "tool", tool: "question", status: "completed", additions: 0, deletions: 0, hasDiff: false, size: 0, live: false };
  expect(formsHoldTurn([form], [], "s")).toBe(true);
  expect(formsHoldTurn([form], [reply("a", { parts: [part] })], "s")).toBe(false);
  expect(formsHoldTurn([], [], "s")).toBe(false);
});

test("the status names a running command and a file read, and goes away while a permission waits", () => {
  useMcpConfigStore.setState({ loadMcpConfigs: async () => true });
  const running = (tool: string): PartShell => ({
    id: tool, messageId: "a", kind: "tool", tool, status: "running", additions: 0, deletions: 0, hasDiff: false, size: 0, live: true,
  });
  const messages = signal([prompt("u"), reply("a", { parts: [running("shell")] })]);
  const permissions = signal<{ session: string }[]>([]);
  const status = createAssistantStatus({
    sessionId: () => "s", directory: () => "/p", working: () => true, sessionModel: () => null, messages, permissions,
  });
  const said = () => {
    const now = status().working?.status;
    return now ? formatAgentStatus(translate, "en", now, "Claude") : null;
  };

  expect(said()).toBe("Claude is running a command");
  messages.set([prompt("u"), reply("a", { parts: [running("read")] })]);
  expect(said()).toBe("Claude is reading a file");
  permissions.set([{ session: "other" }]);
  expect(said()).toBe("Claude is reading a file");
  permissions.set([{ session: "s" }]);
  expect(status().working).toBeUndefined();
  permissions.set([]);
  expect(said()).toBe("Claude is reading a file");
});
