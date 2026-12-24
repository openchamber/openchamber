import { expect, test } from "nsh/test";
import type { MessageShell } from "openchamber-native";

import { createBtwTail } from "../../src/app/btw/btw-tail";

const message = (id: string, role: string, notice?: string): MessageShell => ({ id, role, created: 1, parts: [], notice });
const restart = message("restart", "notice", JSON.stringify({ role: "synthetic", text: "OpenCode restarted", description: "Plugin notice" }));
const comment = message("comment", "notice", JSON.stringify({
  role: "synthetic", text: "Comment on an earlier message",
  metadata: { openchamberContext: { kind: "chat-quote", quote: "Earlier answer", text: "Why is that?" } },
}));
const history = [message("old", "user"), message("boundary", "assistant"), message("question", "user"), comment, restart, message("answer", "assistant")];
const ids = (messages: readonly MessageShell[] | null | undefined) => messages?.map(({ id }) => id);

test("the btw panel shows what follows the fork's boundary, with comments and without session notices", () => {
  expect(ids(createBtwTail("boundary", true).tail(history))).toEqual(["question", "comment", "answer"]);
  expect(ids(createBtwTail("gone", true).tail(history))).toEqual(["old", "boundary", "question", "comment", "answer"]);
});

test("a session notice that arrives later stays out of the btw panel, and a comment comes in", () => {
  const { tail, keep } = createBtwTail("boundary", true);
  tail(history.slice(0, 3));
  expect(keep({ kind: "message", message: restart })).toBe(null);
  expect(keep({ kind: "removed", message: restart })).toBe(null);
  expect(keep({ kind: "message", message: comment })?.message?.id).toBe("comment");
  for (const kind of ["replace", "prepend"]) {
    expect(ids(keep({ kind, messages: history })?.messages)).toEqual(["question", "comment", "answer"]);
  }
});

test("the side panel's chat keeps session notices", () => {
  const { tail, keep } = createBtwTail(null, false);
  expect(ids(tail(history))).toEqual(ids(history));
  expect(keep({ kind: "message", message: restart })?.message?.id).toBe("restart");
});
