import { expect, open, test } from "nsh/test";

const openPrompts = () => open("./prompt-files-app.tsx", { platform: "macos", width: 1200, height: 900 });

test("a prompt's files stand in one row inside its bubble, above the text", async () => {
  const app = await openPrompts();
  const strip = app.layout("id:user-message-msg_1-files");
  const text = app.layout("id:user-message-msg_1-text");
  const first = app.layout("label:pic-0.png");
  const last = app.layout("label:pic-11.png");
  expect([first?.width, first?.height]).toEqual([64, 64]);
  expect(last?.y).toBe(first?.y);
  expect((last?.x ?? 0) - (first?.x ?? 0)).toBe(11 * 70);
  expect(strip?.width ?? 0).toBeLessThan(720 * 0.85);
  expect((text?.y ?? 0) - ((strip?.y ?? 0) + (strip?.height ?? 0))).toBe(8);
});

test("a prompt of files alone has no empty line of text", async () => {
  const app = await openPrompts();
  expect(app.count("id:user-message-msg_2-files")).toBe(1);
  expect(app.count("id:user-message-msg_2-text")).toBe(0);
});

test("a file named by a chip in the text has no card", async () => {
  const app = await openPrompts();
  await app.waitFor("id:prompt-file-chip");
  expect(app.count("id:message-file-notes.txt")).toBe(1);
  expect(app.count("id:message-file-other.txt")).toBe(1);
});

test("a picture without its bytes shows a card with its name", async () => {
  const app = await openPrompts();
  expect(app.layout("label:lost.png")?.width).toBe(144);
  expect(app.texts()).toContain("lost.png");
});

test("the row keeps its place while the message updates and starts over for another message", async () => {
  const app = await open("./prompt-files-app.tsx", { platform: "macos", width: 1200, height: 900, host: { params: { cell: "1" } } });
  const start = app.layout("label:pic-0.png")?.x ?? 0;
  await app.press("id:sideways");
  expect(app.layout("label:pic-0.png")?.x).toBe(start - 200);
  await app.press("id:refresh");
  expect(app.layout("label:pic-0.png")?.x).toBe(start - 200);
  await app.press("id:recycle");
  expect(app.layout("label:pic-0.png")?.x).toBe(start);
});
