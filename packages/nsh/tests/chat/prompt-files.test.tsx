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

test("a sent file's card names its type without a size", async () => {
  const app = await openPrompts();
  await app.waitFor("id:message-file-other.txt");
  expect(app.texts()).toContain("TXT");
  expect(app.texts()).toContain("PDF");
  expect(app.texts().filter((text) => text.includes(" · "))).toEqual([]);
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

test("a pasted file opens its text from its card and from its chip", async () => {
  for (const target of ["id:message-file-other.txt-tile-0", "id:prompt-file-chip"]) {
    const app = await openPrompts();
    await app.waitFor(target);
    await app.press(target);
    await app.waitFor("id:prompt-file-preview");
    expect(app.texts().join("\n")).toContain("hello");
  }
});

test("a sent PDF opens in the viewer of the Mac app", async () => {
  const app = await openPrompts();
  await app.waitFor("id:message-file-plan.pdf-tile-0");
  await app.press("id:message-file-plan.pdf-tile-0");
  await app.waitFor("id:prompt-file-preview");
  expect(app.accessibility("id:prompt-file-preview-pdf-webview")?.name).toBe("plan.pdf");
});

test("a pasted picture opens among the pictures of its message", async () => {
  const app = await openPrompts();
  await app.press("label:pic-1.png");
  await app.waitFor("id:prompt-file-preview");
  expect(app.count("label:Previous image")).toBe(1);
  expect(app.accessibility("id:prompt-file-preview-title")?.name).toBe("pic-1.png");
});

test("a chat without contexts draws file chips, and hiding it closes the open file", async () => {
  const app = await open("./prompt-files-app.tsx", { platform: "macos", width: 1200, height: 900, host: { params: { chat: "1" } } });
  await app.waitFor("id:prompt-file-chip");
  await app.press("id:prompt-file-chip");
  await app.waitFor("id:prompt-file-preview");
  await app.setViewport(900, 900);
  await app.waitUntil(() => app.count("id:prompt-file-preview") === 0);
});

test("an opened file stays open while a streaming reply scrolls its message away", async () => {
  const app = await open("./prompt-files-app.tsx", { platform: "macos", width: 1200, height: 420, host: { params: { chat: "1" } } });
  await app.waitFor("id:prompt-file-chip");
  await app.press("id:reply");
  await app.press("id:prompt-file-chip");
  await app.waitFor("id:prompt-file-preview");
  const above = () => {
    const chip = app.layout("id:prompt-file-chip");
    return !chip || chip.y + chip.height < 0;
  };
  await app.waitUntil(above, { timeout: 15_000 });
  expect(app.count("id:prompt-file-preview")).toBe(1);
  expect(app.texts().join("\n")).toContain("hello");
});

test("linked issues stand as cards before the files and open their page, one named in the text has no card", async () => {
  const app = await open("./prompt-files-app.tsx", { platform: "macos", width: 1200, height: 900, host: { params: { linked: "1" } } });
  await app.waitFor("id:message-link-c1-tile-0");
  expect(app.count("id:user-message-msg_2-text")).toBe(0);
  expect(app.texts().filter((text) => text === "Issue #11: Align the header")).toHaveLength(1);
  expect(app.texts().filter((text) => text === "DEMO-12: Guest report")).toHaveLength(2);
  const card = app.layout("id:message-link-c2-tile-0 >> nth=0");
  const picture = app.layout("label:lost.png");
  expect((card?.x ?? 0) < (picture?.x ?? 0)).toBe(true);
  await app.press("id:message-link-c1-tile-0 >> nth=0");
  await app.waitUntil(() => app.openedUrls().length > 0);
  expect(app.openedUrls()).toEqual(["https://linear.app/acme/issue/APP-42"]);
});

test("on a phone a linked issue opens on the Source Board", async () => {
  const app = await open("./prompt-files-app.tsx", { platform: "ios", host: { params: { phone: "1" } } });
  await app.waitFor("id:board-opened-0");
  await app.press("id:message-link-c0-tile-0");
  await app.waitFor("id:board-opened-1");
  expect(app.openedUrls()).toEqual([]);
});
