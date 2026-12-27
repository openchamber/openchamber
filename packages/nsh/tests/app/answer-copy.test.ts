import { expect, test } from "nsh/test";

import { answerClipboardItem } from "../../src/app/chat/answer-copy";

const ANSWER = [
  "## Plan for **today**", "Read the [guide](https://example.com/guide) and `run.ts`\nbefore ~5 and ~6.",
  "- first\n- **second**\n  - inner\n- [x] done", "3. three\n4. four", "> quoted *words*", "```ts\nconst a = 1\n\nlet b\n```",
  "| A | B |\n| - | - |\n| 1 | **2** |", "Sum \\(a_1 + b_1\\).",
].join("\n\n");

test("an answer copied as plain text loses its marks and keeps its list markers and lines", () => {
  expect(answerClipboardItem(ANSWER, true).text).toBe([
    "Plan for today", "Read the guide and run.ts\nbefore ~5 and ~6.", "• first\n• second\n  • inner\n• ☑ done", "3. three\n4. four",
    "quoted words", "const a = 1\n\nlet b", "A\tB\n1\t2", "Sum a_1 + b_1.",
  ].join("\n\n"));
});

test("an answer copied as Markdown is unchanged and comes with HTML", () => {
  const { text, html } = answerClipboardItem(ANSWER, false);
  expect(text).toBe(ANSWER);
  for (const part of ["<h2>Plan for <strong>today</strong></h2>", "<li>first</li>", '<a href="https://example.com/guide">guide</a>', "~5 and ~6"]) expect(html).toContain(part);
});
