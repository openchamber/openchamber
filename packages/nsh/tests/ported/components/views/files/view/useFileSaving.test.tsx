import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const writes = (app: App) => app.accessibility("id:writes")?.name;
const opened = async () => {
  const app = await open("./useFileSaving-app.tsx", { clock: {} });
  await app.clock?.runFor(50);
  return app;
};

test("opening a file writes nothing", async () => {
  const app = await opened();
  await app.press("id:load");
  await app.clock?.runFor(5_000);
  expect(writes(app)).toBe("none");
});

test("re-rendering the open file keeps its draft and writes nothing", async () => {
  const app = await opened();
  await app.press("id:load");
  for (let round = 0; round < 5; round += 1) {
    await app.press("id:rerender-same-file");
    await app.clock?.runFor(400);
  }
  await app.clock?.runFor(5_000);
  expect(writes(app)).toBe("none");
});

test("a change the editor reports while the file is still loading is not taken as the draft", async () => {
  const app = await opened();
  await app.press("id:editor-reports-empty");
  await app.press("id:load");
  await app.clock?.runFor(5_000);
  expect(writes(app)).toBe("none");
});

test("a real edit auto-saves after the quiet delay", async () => {
  const app = await opened();
  await app.press("id:load");
  await app.press("id:user-types");
  await app.clock?.runFor(2_000);
  expect(writes(app)).toBe(JSON.stringify("# Project\n\nHello.\nmore\n"));
});

test("clearing a loaded file on purpose auto-saves it empty, as React does", async () => {
  const app = await opened();
  await app.press("id:load");
  await app.press("id:editor-reports-empty");
  await app.clock?.runFor(2_000);
  expect(writes(app)).toBe(JSON.stringify(""));
});

test("a save that ends after another file was loaded leaves that file's text alone", async () => {
  const app = await opened();
  await app.press("id:load");
  await app.press("id:slow-write");
  await app.press("id:user-types");
  await app.press("id:save");
  await app.clock?.runFor(50);
  expect(writes(app)).toBe(JSON.stringify("# Project\n\nHello.\nmore\n"));
  await app.press("id:load-another");
  await app.press("id:finish-write");
  await app.clock?.runFor(50);
  expect(app.accessibility("id:shown")?.name).toBe(JSON.stringify(["Another file.\n", "Another file.\n"]));
  expect(app.accessibility("id:kept")?.name).toBe("none");
});

test("a save that ends after its file was opened again with the same draft leaves nothing unsaved", async () => {
  const app = await opened();
  await app.press("id:load");
  await app.press("id:slow-write");
  await app.press("id:user-types");
  await app.press("id:save");
  await app.clock?.runFor(50);
  await app.press("id:load-again-with-draft");
  await app.press("id:finish-write");
  await app.clock?.runFor(50);
  const typed = "# Project\n\nHello.\nmore\n";
  expect(app.accessibility("id:shown")?.name).toBe(JSON.stringify([typed, typed]));
  expect(app.accessibility("id:kept")?.name).toBe("none");
});

test("a save that ends on the same file makes its text the saved one", async () => {
  const app = await opened();
  await app.press("id:load");
  await app.press("id:slow-write");
  await app.press("id:user-types");
  await app.press("id:save");
  await app.clock?.runFor(50);
  await app.press("id:finish-write");
  await app.clock?.runFor(50);
  const typed = "# Project\n\nHello.\nmore\n";
  expect(app.accessibility("id:shown")?.name).toBe(JSON.stringify([typed, typed]));
});
