import { expect, test } from "nsh/test";

import { createLiveDrafts, draftsOfField, type DraftField } from "../../src/chat/live-drafts";
import type { Attachment } from "../../src/ui/composer/attachments";

const image = (id: number, filename = "image.png", bytes = [id]): Attachment => ({
  id,
  filename,
  mimeType: "image/png",
  size: bytes.length,
  source: "paste",
  file: new File([new Uint8Array(bytes)], filename, { type: "image/png" }),
});

test("a failed send puts the text and files back in its own session", () => {
  const drafts = createLiveDrafts();
  const files = [image(1)];
  drafts.edit("a", "first [image.png] ", files);
  const token = drafts.sent("a");
  expect(token).not.toBe(null);
  if (token === null) throw new Error("no send token");
  expect(drafts.draft("a").text).toBe("");

  const restored = drafts.failed("a", { text: "first [image.png] ", attachments: files }, "Message not sent: down", token);

  expect(restored?.text).toBe("first [image.png] ");
  expect(restored?.attachments.map((file) => file.id)).toEqual([1]);
  expect(drafts.draft("b").text).toBe("");
  expect(drafts.error("a")).toContain("down");
  expect(drafts.error("b")).toBe(null);
});

test("a second send is refused while the first is pending, in that session only", () => {
  const drafts = createLiveDrafts();
  const first = [image(1)];
  drafts.edit("a", "first", first);
  const token = drafts.sent("a");
  expect(token).not.toBe(null);
  expect(drafts.sent("a")).toBe(null);
  expect(drafts.sent("b")).not.toBe(null);

  expect(drafts.failed("a", { text: "first", attachments: first }, "down", token!)?.text).toBe("first");
  expect(drafts.sent("a")).not.toBe(null);
});

test("of two fields that show one chat, the one that sent gets its message back", () => {
  const shared = createLiveDrafts();
  const open = (session: string) => {
    const state = { session, text: "" };
    const field: DraftField = { key: () => state.session, shown: () => ({ text: state.text, attachments: [] }) };
    return { state, field, drafts: draftsOfField(shared, field) };
  };
  const main = open("a"), side = open("a");
  side.state.text = "beside";
  side.drafts.edit("a", "beside", []);
  let token = main.drafts.sent("a")!;
  expect(main.drafts.failed("a", { text: "sent", attachments: [] }, null, token)?.text).toBe("sent");
  expect([main, side].map(({ field }) => shared.returnedTo("a", field))).toEqual([true, false]);

  main.drafts.settled("a", token);
  token = main.drafts.sent("a")!;
  side.drafts.edit("a", "beside", []);
  expect(main.drafts.failed("a", { text: "sent", attachments: [] }, null, token)?.text).toBe("sent");
  expect(shared.returnedTo("a", side.field)).toBe(false);

  token = main.drafts.sent("a")!;
  main.state.session = "b";
  main.drafts.failed("a", { text: "sent", attachments: [] }, null, token);
  expect(shared.returnedTo("a", side.field)).toBe(false);
  side.state.text = "";
  expect(shared.returnedTo("a", side.field)).toBe(true);
});

test("text that moved into the shown chat before its editor drew it is kept when a send fails", () => {
  const shared = createLiveDrafts();
  const field: DraftField = { key: () => "draft", shown: () => ({ text: "", attachments: [] }) };
  const drafts = draftsOfField(shared, field);
  const token = drafts.sent("draft")!;
  shared.edit("session", "typed since", []);
  drafts.move("session", "draft");
  expect(drafts.failed("draft", { text: "sent", attachments: [] }, null, token)?.text).toBe("typed since\n\nsent");
  expect(shared.returnedTo("draft", field)).toBe(true);
});

test("a settled send lets the session send again", () => {
  const drafts = createLiveDrafts();
  drafts.edit("a", "first", []);
  const token = drafts.sent("a")!;
  drafts.settled("a", token);
  expect(drafts.draft("a").text).toBe("");
  expect(drafts.sent("a")).not.toBe(null);
});

test("a failed send keeps a newer image of the same name with its own bytes", async () => {
  const drafts = createLiveDrafts();
  const first = [image(1, "image.png", [1, 1])];
  drafts.edit("a", "first [image.png] ", first);
  const token = drafts.sent("a")!;
  const newer = [image(2, "image.png", [2, 2])];
  drafts.edit("a", "second [image.png] ", newer);

  const restored = drafts.failed("a", { text: "first [image.png] ", attachments: first }, "down", token);

  expect(restored?.text).toBe("second [image.png] \n\nfirst [image-2.png] ");
  expect(restored?.attachments.map((file) => [file.id, file.filename])).toEqual([[2, "image.png"], [1, "image-2.png"]]);
  const bytes = await Promise.all((restored?.attachments ?? []).map(async (file) => [...(await file.file!.bytes())]));
  expect(bytes).toEqual([[2, 2], [1, 1]]);
});

test("a failed send comes back after the newer draft that only mentions its image", () => {
  const drafts = createLiveDrafts();
  const failed = [image(1)];
  drafts.edit("a", "first [image.png] ", failed);
  const token = drafts.sent("a")!;
  drafts.edit("a", "look at [image.png] please", []);

  const restored = drafts.failed("a", { text: "first [image.png] ", attachments: failed }, "down", token);

  expect(restored?.text).toBe("look at [image.png] please\n\nfirst [image.png] ");
  expect(restored?.attachments.map((file) => file.id)).toEqual([1]);
});

test("a failure from an older send leaves a newer send alone", () => {
  const drafts = createLiveDrafts();
  const first = [image(1)];
  drafts.edit("a", "first", first);
  const firstToken = drafts.sent("a")!;
  const secondToken = drafts.sent("a");
  expect(secondToken).toBe(null);

  expect(drafts.failed("a", { text: "first", attachments: first }, "down", firstToken + 1)).toBe(null);
  expect(drafts.draft("a").text).toBe("");
});

test("a failed send restores its cited file without bringing back a removed citation from newer edits", () => {
  const drafts = createLiveDrafts();
  const sent = { text: "first [a.png]", attachments: [image(1, "a.png")] };
  const token = drafts.sent("a")!;
  drafts.edit("a", "second", [image(2, "b.png")]);
  const restored = drafts.failed("a", sent, "down", token);
  expect(restored?.text).toBe("second\n\nfirst [a.png]");
  expect(restored?.attachments.map((file) => file.filename)).toEqual(["a.png"]);
});

test("moving a draft does not revive a removed citation or attach it to another draft's bracketed text", () => {
  const drafts = createLiveDrafts();
  drafts.edit("source", "Reworded", [image(1, "removed.png"), image(2, "also-removed.png")]);
  drafts.edit("destination", "Plain text [removed.png]", []);
  drafts.move("source", "destination");
  expect(drafts.draft("destination")).toEqual({ text: "Plain text [removed.png]\n\nReworded", confirmedMentions: [], attachments: [] });
});

test("moving to an empty draft keeps only the attachments the text still cites", () => {
  const drafts = createLiveDrafts();
  drafts.edit("source", "Keep [kept.png]", [image(1, "removed.png"), image(2, "kept.png")]);
  drafts.move("source", "destination");
  const moved = drafts.draft("destination");
  expect(moved.text).toBe("Keep [kept.png]");
  expect(moved.attachments.map((file) => file.id)).toEqual([2]);
});

test("a move into a draft that has text keeps both, renaming a taken file name", () => {
  const drafts = createLiveDrafts();
  drafts.edit("new", "typed meanwhile [image.png] ", [image(2)]);
  drafts.edit("", "before any session [image.png] ", [image(1)]);
  drafts.move("", "new");
  const moved = drafts.draft("new");
  expect(moved.text).toBe("typed meanwhile [image.png] \n\nbefore any session [image-2.png] ");
  expect(moved.attachments.map((file) => [file.id, file.filename])).toEqual([[2, "image.png"], [1, "image-2.png"]]);
  expect(drafts.draft("").text).toBe("");
});

test("a failed send typed again word for word comes back once", () => {
  const drafts = createLiveDrafts();
  drafts.edit("a", "same", []);
  const token = drafts.sent("a")!;
  drafts.edit("a", "same", []);
  expect(drafts.failed("a", { text: "same", attachments: [] }, "down", token)?.text).toBe("same");
});

test("a failed send renames each cited file once, even when a new name is another cited name", () => {
  const drafts = createLiveDrafts();
  const sent = { text: "see [report.png] and [report-2.png]", attachments: [image(1, "report.png"), image(2, "report-2.png")] };
  const token = drafts.sent("a")!;
  drafts.edit("a", "later [report.png]", [image(3, "report.png")]);
  const restored = drafts.failed("a", sent, "down", token);
  const [first, second] = (restored?.attachments ?? []).slice(1);
  expect(restored?.attachments.map((file) => file.id)).toEqual([3, 1, 2]);
  expect(new Set(restored?.attachments.map((file) => file.filename)).size).toBe(3);
  expect(restored?.text).toBe(`later [report.png]\n\nsee [${first.filename}] and [${second.filename}]`);
});

test("a failed send keeps the picture names its document's text mentions and renames the newer file instead", () => {
  const drafts = createLiveDrafts();
  const sent = {
    text: "read [plan.docx]",
    attachments: [{ ...image(1, "plan.docx"), documentId: 7 }, { ...image(2, "plan-image-1.png"), documentId: 7 }],
  };
  const token = drafts.sent("a")!;
  drafts.edit("a", "look [plan-image-1.png]", [image(3, "plan-image-1.png")]);
  const restored = drafts.failed("a", sent, "down", token);
  const renamed = restored?.attachments.find((file) => file.id === 3)?.filename;
  expect(renamed).not.toBe("plan-image-1.png");
  expect(restored?.attachments.map((file) => [file.id, file.filename])).toEqual([[3, renamed], [1, "plan.docx"], [2, "plan-image-1.png"]]);
  expect(restored?.text).toBe(`look [${renamed}]\n\nread [plan.docx]`);
});
