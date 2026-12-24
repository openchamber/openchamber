import { expect, test } from "nsh/test";

import type { TextPart } from "@/lib/opencode/model";

import { filterPromptEntries, getMessagePreview } from "../../src/chat/prompt-preview-text";
import { promptEntriesOf, promptPreviewsOf, promptRailOf, railActiveTurnId, timelinePromptOf } from "../../src/chat/prompt-previews";
import { translateUi } from "../../src/lib/i18n/ui-translate";

const messages = [
  { id: "u1", role: "user", created: 1, parts: [{ id: "a", kind: "text", preview: "Hello" }] },
  { id: "r1", role: "assistant", created: 2, parts: [{ id: "b", kind: "text", preview: "Hi" }] },
  { id: "u2", role: "user", created: 3, parts: [{ id: "c", kind: "text", preview: "  " }] },
  { id: "u3", role: "user", created: 4, parts: [{ id: "d", kind: "file", preview: null }] },
  { id: "u4", role: "user", created: 5, parts: [{ id: "e", kind: "text", preview: "x".repeat(100) }] },
];

const NO_CONTEXT = () => [];
const NO_TEXTS = new Map<string, string>();

// A diff comment as the composer posts it: a synthetic message whose metadata carries the comment.
const diffComment = (messageId: string): { part: TextPart } => ({
  part: {
    id: `ctx:${messageId}`, sessionID: "s", messageID: messageId, type: "text",
    text: "<serialized comment block>",
    metadata: { openchamberContext: {
      kind: "code-comment", source: "diff", fileLabel: "src/retry.ts", startLine: 12, endLine: 12,
      language: "ts", code: "await sleep(ms)", text: "honour the signal here",
    } },
  },
});

test("a prompt counts when it has words, a file or a folded comment, as React's foldPromptEntries", () => {
  const previews = promptPreviewsOf(messages);
  expect(previews.map((prompt) => [prompt.id, prompt.readable])).toEqual([["u1", true], ["u2", false], ["u3", true], ["u4", true]]);
  expect(promptEntriesOf("s", previews, NO_TEXTS, NO_CONTEXT).map((entry) => entry.id)).toEqual(["u1", "u3", "u4"]);
  const withComment = promptEntriesOf("s", previews, NO_TEXTS, (id) => (id === "u2" ? [diffComment("c2")] : []));
  expect(withComment.map((entry) => entry.id)).toEqual(["u1", "u2", "u3", "u4"]);
});

test("a comment-only prompt previews as React's labelled summary, not the serialized block", () => {
  const [entry] = promptEntriesOf("s", promptPreviewsOf(messages).filter((prompt) => prompt.id === "u2"), NO_TEXTS, () => [diffComment("c2")]);
  const summary = `${translateUi("chat.message.context.codeCommentLine", { file: "retry.ts", line: 12 })}: honour the signal here`;
  expect(getMessagePreview(entry.parts, 160, translateUi)).toBe(summary);
  expect(timelinePromptOf(entry).preview).toBe(summary.length > 80 ? `${summary.slice(0, 80)}…` : summary);
});

test("the rail searches the prompt's whole text, past the shell's preview, as React's filterPromptEntries", () => {
  const whole = new Map([["u4", `${"x".repeat(100)} deepword`]]);
  const rail = promptRailOf(promptEntriesOf("s", promptPreviewsOf(messages), whole, NO_CONTEXT), false);
  const rows = rail.promptTurnIds.map((turnId) => ({ turnId }));
  expect(filterPromptEntries(rows, rail.promptPreviewsByTurnId, "deepword").map((row) => row.turnId)).toEqual(["u4"]);
});

test("the rail's active turn falls back to the nearest earlier prompt, as React's usePromptRail", () => {
  const rail = promptRailOf(promptEntriesOf("s", promptPreviewsOf(messages), NO_TEXTS, NO_CONTEXT), false);
  const hasPrompt = (id: string) => rail.promptPreviewsByTurnId.has(id);
  expect(railActiveTurnId("u2", ["u1", "u2", "u3"], hasPrompt)).toBe("u1");
  expect(railActiveTurnId("head:r0", ["head:r0", "u1"], hasPrompt)).toBe(null);
  expect(railActiveTurnId(null, ["u1"], hasPrompt)).toBe(null);
});

test("the rail leaves out later prompts another session sent, as React's buildPromptPreviewsByTurnId", () => {
  const sent = messages.map((message) => (message.id === "u1" || message.id === "u3" ? { ...message, promptOriginSessionId: "ses_other" } : message));
  const entries = promptEntriesOf("s", promptPreviewsOf(sent), NO_TEXTS, NO_CONTEXT);
  expect(entries.map((entry) => entry.id)).toEqual(["u1", "u3", "u4"]);
  expect(promptRailOf(entries, false).promptTurnIds).toEqual(["u1", "u4"]);
  expect(promptRailOf(entries, true).promptTurnIds).toEqual(["u1", "u3", "u4"]);
});

test("the Timeline row searches and previews the prompt's whole text, cut at 80 characters", () => {
  const whole = new Map([["u1", "Hello\nand a word past the preview"], ["u4", "x".repeat(100)]]);
  const entries = promptEntriesOf("s", promptPreviewsOf(messages), whole, NO_CONTEXT);
  const row = timelinePromptOf(entries[0]);
  expect(row.fullText).toBe("Hello\nand a word past the preview");
  expect(row.preview).toBe("Hello and a word past the preview");
  expect(timelinePromptOf(entries[2]).preview).toBe(`${"x".repeat(80)}…`);
});
