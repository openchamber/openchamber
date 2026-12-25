import { expect, open, test } from "nsh/test";

const launch = () => open("./markdown-find-app.tsx", { platform: "macos", width: 800, height: 600 });
type App = Awaited<ReturnType<typeof launch>>;

const find = async (app: App, query: string) => {
  await app.press("id:find");
  await app.type("id:preview-find-input", query);
  await app.wait(400);
};
// Where a text shows inside the preview's 400 pt viewport.
const placeOf = (app: App, text: string) => {
  const box = app.layout(`id:preview-content >> text:${text}`);
  const port = app.layout("id:preview-scroller");
  if (!box || !port) throw new Error(`Missing ${text}`);
  return { top: box.y - port.y, bottom: box.y + box.height - port.y, height: port.height };
};

test("Find counts what the preview shows, not the Markdown source", async () => {
  const app = await launch();
  await find(app, "relay");
  // The link's address and the table's markup hold the word too, but are not on screen.
  expect(app.texts()).toContain("1/3");
});

test("the next match scrolls into view, and the first one again on wrapping", async () => {
  const app = await launch();
  await find(app, "relay");
  await app.press("id:preview-find-previous");
  await app.wait(400);
  expect(app.texts()).toContain("3/3");
  const last = placeOf(app, "last match");
  expect(last.top).toBeGreaterThanOrEqual(0);
  expect(last.bottom).toBeLessThanOrEqual(last.height + 1);
  await app.press("id:preview-find-next");
  await app.wait(400);
  expect(app.texts()).toContain("1/3");
  expect(placeOf(app, "Setup guide").bottom).toBeGreaterThan(-60);
});

test("Find keeps its field and query while the focus moves in and out of the preview", async () => {
  const app = await launch();
  await find(app, "relay");
  await app.press("id:outline");
  await app.wait(100);
  expect(app.texts()).toContain("1/3");
});

test("Return walks the matches and keeps the field, so Escape still closes Find", async () => {
  const app = await launch();
  await find(app, "relay");
  await app.keyboard.press("return");
  await app.keyboard.press("return");
  expect(app.texts()).toContain("3/3");
  await app.keyboard.press("shift+return");
  expect(app.texts()).toContain("2/3");
  await app.keyboard.press("escape");
  expect(app.count("id:preview-find")).toBe(0);
});

test("Escape closes Find, not the notification shown beside it", async () => {
  const app = await launch();
  await app.press("id:notify");
  await app.waitFor("text:Update available");
  await find(app, "relay");
  await app.keyboard.press("escape");
  expect(app.count("id:preview-find")).toBe(0);
  expect(app.texts()).toContain("Update available");
});

test("an edit counts again and keeps Find and its query", async () => {
  const app = await launch();
  await find(app, "relay");
  await app.press("id:append");
  await app.wait(400);
  expect(app.texts()).toContain("1/4");
});

test("the outline lists the headings and jumps to the chosen one, also when its text repeats", async () => {
  const app = await launch();
  await app.press("id:outline");
  await app.waitUntil(() => app.count("id:preview-outline-command-1-text") === 1);
  expect(app.count("id:preview-outline")).toBe(1);
  expect(app.count("id:preview-outline-command-1-text")).toBe(1);
  await app.press("id:preview-outline-command-1");
  await app.wait(400);
  const heading = placeOf(app, "Middle paragraph 1.");
  expect(heading.top).toBeGreaterThan(0);
  expect(heading.top).toBeLessThan(80);
});

test("with Find open, a chosen heading stays in view instead of going back to the match", async () => {
  const app = await launch();
  await find(app, "starts first");
  await app.press("id:outline");
  await app.waitUntil(() => app.count("id:preview-outline-command-1-text") === 1);
  await app.press("id:preview-outline-command-1");
  await app.wait(400);
  const heading = placeOf(app, "Middle paragraph 1.");
  expect(heading.top).toBeGreaterThan(0);
  expect(heading.top).toBeLessThan(80);
});

test("Find counts the front matter's texts before the document's and scrolls to each match", async () => {
  const app = await launch();
  await app.press("id:frontmatter");
  await app.wait(100);
  expect(placeOf(app, "note").top).toBeGreaterThan(400);
  // One in the front matter's last property, one in the document's first paragraph.
  await find(app, "starts");
  expect(app.texts()).toContain("1/2");
  const note = placeOf(app, "note");
  expect(note.top).toBeGreaterThan(0);
  expect(note.bottom).toBeLessThanOrEqual(note.height + 1);
  await app.press("id:preview-find-next");
  await app.wait(400);
  expect(app.texts()).toContain("2/2");
  const heading = placeOf(app, "Setup guide");
  expect(heading.top).toBeGreaterThan(0);
  expect(heading.bottom).toBeLessThan(heading.height);
});
