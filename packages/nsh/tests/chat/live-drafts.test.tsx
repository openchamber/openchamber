import { expect, test } from "nsh/test";

import { createLiveDrafts } from "../../src/chat/live-drafts";

test("a failed send puts the text back in its own session", () => {
  const drafts = createLiveDrafts();
  drafts.edit("a", "first");
  drafts.sent("a");
  expect(drafts.draft("a")).toBe("");

  drafts.failed("a", "first", "Message not sent: down");

  expect(drafts.draft("a")).toBe("first");
  expect(drafts.draft("b")).toBe("");
  expect(drafts.error("a")).toContain("down");
  expect(drafts.error("b")).toBe(null);
});

test("a failed send keeps newer edits and never touches another session", () => {
  const drafts = createLiveDrafts();
  drafts.edit("a", "first");
  drafts.sent("a");
  drafts.edit("a", "second");
  drafts.edit("b", "other");

  drafts.failed("a", "first", "Message not sent: down");

  expect(drafts.draft("a")).toBe("second");
  expect(drafts.draft("b")).toBe("other");
  expect(drafts.error("a")).toContain("down");
});
