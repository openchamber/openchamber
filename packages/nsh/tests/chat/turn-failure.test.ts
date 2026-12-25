import { expect, test } from "nsh/test";
import type { MessageShell } from "openchamber-native";

import { lastMessageState, storedFailure } from "../../src/chat/turn-failure";

const shell = (id: string, role: string, more: Partial<MessageShell> = {}): MessageShell => ({ id, role, created: 5, parts: [], ...more });
const end = (outcome: string, error?: { type: string; message: string }) => shell("end", "idle", { notice: JSON.stringify({ role: "idle", outcome, error, created: 9 }) });

test("a run that failed before its first step keeps the error it ended with", () => {
  const messages = [shell("u1", "user"), end("failed", { type: "provider", message: "No credit" })];
  expect(storedFailure(messages, undefined)).toEqual({ outcome: "failed", recordedError: { type: "provider", message: "No credit" }, parentToolError: null });
  expect(storedFailure([messages[0], end("interrupted")], undefined)?.outcome).toBe("interrupted");
});

test("an older failure is gone once a newer prompt runs, and the recorded end wins over the session's", () => {
  expect(storedFailure([shell("u1", "user"), end("failed"), shell("u2", "user")], undefined)).toBe(null);
  expect(storedFailure([shell("u1", "user"), end("succeeded")], "failed")).toBe(null);
  expect(storedFailure([shell("u1", "user")], "failed")?.outcome).toBe("failed");
});

test("the newest answer is dated by its end and carries its error", () => {
  expect(lastMessageState(undefined)).toBe(null);
  expect(lastMessageState(shell("a1", "assistant", { completed: 8, error: "{}" }))).toEqual({ role: "assistant", timestamp: 8, hasError: true });
  expect(lastMessageState(shell("u1", "user"))).toEqual({ role: "user", timestamp: 5, hasError: false });
});
