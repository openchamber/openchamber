import { expect, test } from "nsh/test";
import type { MessageShell, PartShell } from "openchamber-native";

import { createActionText, type ActionScope } from "../../src/app/chat/action-text";
import { leadBlockReader } from "../../src/chat/lead-blocks";
import { hiddenReplyText, projectLeadChat } from "../../src/chat/lead-conversation";
import { splitTurns, toolPart, turnRows, type Row } from "../../src/chat/rows";

const block = (title: string) => `\`\`\`openui-lang\nroot = Stack([card])\ncard = Card("${title}", [Text("Body")])\n\`\`\``;
const program = (title: string) => `root = Stack([card])\ncard = Card("${title}", [Text("Body")])`;
const texts = new Map<string, string>();
const states = () => null;

function text(id: string, value: string): PartShell {
  texts.set(id, value);
  return { id, messageId: "", kind: "text", additions: 0, deletions: 0, hasDiff: false, hasUiBlock: value.includes("openui-lang"), hasVisibleText: true, size: 0, live: false };
}
const user = (id: string): MessageShell => ({ id, role: "user", created: 1, parts: [{ ...text(`${id}:text`, "Hi"), messageId: id }] });
const wake = (id: string): MessageShell => ({ id, role: "notice", created: 1, parts: [], notice: JSON.stringify({ text: "", description: "Worker", metadata: { source: "openchamber-session" } }) });
const reply = (id: string, parts: PartShell[], ended = true): MessageShell => ({
  id, role: "assistant", created: 2, ...(ended && { completed: 3, finish: "stop" }), parts: parts.map((part) => ({ ...part, messageId: id })),
});

const answered = [user("u"), reply("a", [text("a:text", "Ok.")])];

async function chatOf(messages: MessageShell[], published: Record<string, true> = {}) {
  await new Promise<void>((ready) => {
    if (leadBlockReader("/p", ready)) ready();
  });
  return projectLeadChat(messages, { published }, {
    toolPartOf: (part) => toolPart(part, states), textOf: (id) => texts.get(id) ?? "", blocks: () => leadBlockReader("/p", () => {}),
  });
}

async function chatRows(messages: MessageShell[], published: Record<string, true> = {}): Promise<Row[]> {
  const { messages: drawn } = await chatOf(messages, published);
  return splitTurns(drawn).flatMap((turn) => turnRows(turn, { open: new Set() }, false, states));
}
const shown = (rows: Row[]) => rows.flatMap((row) => {
  if (row.kind === "text") return [row.blocks ?? row.partId];
  return row.kind === "tool" ? [row.tool] : row.kind === "footer" ? ["footer"] : [];
});

test("a hidden reply shows only its finished UI blocks, a published one all of its text", async () => {
  const around = `Before.\n\n${block("One")}\n\nBetween.\n\n${block("Two")}\n\nAfter.`;
  const messages = [user("u"), reply("own", [text("own:text", around)]), wake("w1"), reply("hidden", [text("hidden:text", around)]), wake("w2"), reply("shared", [text("shared:text", around)])];
  expect(shown(await chatRows(messages, { shared: true }))).toEqual(["own:text", "footer", [program("One"), program("Two")], "footer", "shared:text", "footer"]);
});

test("a hidden reply without a block that can be drawn stays hidden", async () => {
  const messages = [...answered, wake("w"), reply("hidden", [text("broken", "Before.\n\n```openui-lang\nroot = Stack([missing\n```\n\nAfter."), text("open", "```openui-lang\nroot = Stack([card])")])];
  expect(shown(await chatRows(messages))).toEqual(["a:text", "footer"]);
});

test("copy, the share picture and read-aloud take only what a hidden reply shows", async () => {
  const around = `Before.\n\n${block("One")}\n\nAfter.`;
  const page: PartShell = { ...text("page", ""), kind: "tool", tool: "openchamber_render", status: "completed" };
  const messages = [user("u"), reply("own", [text("own:text", around)]), wake("w1"), reply("hidden", [text("hidden:text", around), page]), wake("w2"), reply("shared", [text("shared:text", around)])];
  const projection = await chatOf(messages, { shared: true });
  const ids = ["own", "hidden", "shared"];
  const { readTexts } = createActionText({ assistantMessageIds: () => ids, shownText: (id) => hiddenReplyText(projection, id) });
  const unused = () => Promise.reject(new Error("not used"));
  const readText: ActionScope["actions"]["readText"] = async (_session, id) => `whole ${id}`;
  const read = await Promise.all(ids.map((messageId) => readTexts({ sessionId: "s", directory: "/p", isCurrent: () => true, actions: { readText, setPin: unused, fork: unused } }, { kind: "footer", key: messageId, turnId: "u", messageId, created: 1, timestamp: 1, hasText: true, providerId: null, modelId: null, variant: null, agent: "", durationMs: null, error: null, changedFiles: [] }, false)));
  expect(read.flat()).toEqual(["whole own", block("One"), "whole shared"]);
});
