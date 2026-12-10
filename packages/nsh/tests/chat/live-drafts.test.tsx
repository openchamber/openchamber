import { expect, test } from "nsh/test";

import { createLiveDrafts } from "../../src/chat/live-drafts";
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

  expect(restored?.text).toBe("second [image.png] [image-2.png] ");
  expect(restored?.attachments.map((file) => [file.id, file.filename])).toEqual([[2, "image.png"], [1, "image-2.png"]]);
  const bytes = await Promise.all((restored?.attachments ?? []).map(async (file) => [...(await file.file!.bytes())]));
  expect(bytes).toEqual([[2, 2], [1, 1]]);
});

test("a failed image is restored when the newer draft only mentions its name", () => {
  const drafts = createLiveDrafts();
  const failed = [image(1)];
  drafts.edit("a", "first [image.png] ", failed);
  const token = drafts.sent("a")!;
  drafts.edit("a", "look at [image.png] please", []);

  const restored = drafts.failed("a", { text: "first [image.png] ", attachments: failed }, "down", token);

  expect(restored?.text).toBe("look at [image.png] please");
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

test("restoring a failed upload leaves a removed citation out of the newer draft", () => {
  const drafts = createLiveDrafts();
  const sent = { text: "first [a.png]", attachments: [image(1, "a.png")] };
  const token = drafts.sent("a")!;
  drafts.edit("a", "second", [image(2, "b.png")]);
  const restored = drafts.failed("a", sent, "down", token);
  expect(restored?.text).toBe("second [a.png] ");
});
