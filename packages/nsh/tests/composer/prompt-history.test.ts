import { expect, test } from "nsh/test";

import type { Message, Part } from "@/lib/opencode/model";

import { transcriptHistoryOf } from "../../src/app/composer/transcript-prompts";
import { DraftHistory, type HistoryDraft } from "../../src/ui/composer/history";

const value = (text: string): HistoryDraft => ({ text, attachments: [] });

test("a host's history steps older from the newest and back to the draft, as React's useMessageHistory", () => {
  const values = [value("first"), value("second")];
  const history = new DraftHistory(() => ({ values, identity: "s1" }));
  expect(history.canStep("")).toBe(true);
  expect(history.step(-1, value(""))?.text).toBe("second");
  expect(history.canStep("second")).toBe(true);
  expect(history.step(-1, value("second"))?.text).toBe("first");
  expect(history.step(-1, value("first"))).toBe(null);
  expect(history.step(1, value("first"))?.text).toBe("second");
  expect(history.step(1, value("second"))?.text).toBe("");
});

test("a pick jumps to its entry only while the entry is still there, as React's jumpTo", () => {
  let values = [value("first"), value("second")];
  const history = new DraftHistory(() => ({ values, identity: "s1" }));
  expect(history.jumpTo(0, value("typed"), values[0])?.text).toBe("first");
  values = [value("other")];
  expect(history.jumpTo(0, value("typed"), value("first"))).toBe(null);
});

test("a new identity starts over at the newest entry", () => {
  let identity = "s1";
  const history = new DraftHistory(() => ({ values: [value(identity)], identity }));
  expect(history.step(-1, value(""))?.text).toBe("s1");
  identity = "s2";
  expect(history.canStep("s1")).toBe(false);
  expect(history.step(-1, value(""))?.text).toBe("s2");
});

test("without a host the history holds the drafts sent from the composer", () => {
  const history = new DraftHistory();
  expect(history.canStep("")).toBe(false);
  history.sent(value("sent once"));
  expect(history.step(-1, value(""))?.text).toBe("sent once");
});

// SAFETY: transcriptHistoryOf reads id, role and time of a message and type and text of a part.
const item = (id: string, role: "user" | "assistant", text: string): { info: Message; parts: Part[] } => ({
  info: { id, role, time: { created: Number(id.slice(4)) } } as never,
  parts: [{ id: `${id}:p`, sessionID: "s", messageID: id, type: "text", text }],
});

test("the session's prompts are each user message's first text, oldest first, up to a staged revert", () => {
  const page = [item("msg_3", "user", "third"), item("msg_2", "assistant", "answer"), item("msg_1", "user", "first")];
  expect(transcriptHistoryOf(page).history.map((prompt) => prompt.text)).toEqual(["first", "third"]);
  expect(transcriptHistoryOf(page, "msg_3").history.map((prompt) => prompt.text)).toEqual(["first"]);
  expect(transcriptHistoryOf(page, "msg_9").history.map((prompt) => prompt.text)).toEqual(["first", "third"]);
});

test("shell recall uses commands, excludes their output, and follows the revert marker", () => {
  const command = (id: string, text: string): { info: Message; parts: Part[] } => {
    const entry = item(id, "assistant", "shell output");
    return { ...entry, info: { ...entry.info, role: "shell", command: text } as Message };
  };
  const page = [command("msg_3", "pwd"), item("msg_2", "user", "prompt"), command("msg_1", "ls")];
  expect(transcriptHistoryOf(page).commands.map(({ text }) => text)).toEqual(["ls", "pwd"]);
  expect(transcriptHistoryOf(page, "msg_3").commands.map(({ text }) => text)).toEqual(["ls"]);
  expect(transcriptHistoryOf(page).history.map(({ text }) => text)).toEqual(["prompt"]);
});
