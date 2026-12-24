import { expect, open, test } from "nsh/test";

const start = (reducedMotion: boolean) => open("./dialog-growth-app.tsx", { platform: "macos", width: 400, height: 200, clock: {}, reducedMotion });

test("a dialog is drawn at 98% first, then grows to its full size over 150 ms", async () => {
  const app = await start(false);
  app.clock!.pause();
  expect(app.texts()).toEqual(["at 98%", "over 150 ms"]);
  await app.host.send("toggle", null);
  expect(app.texts()).toContain("at 98%");
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("full size");
});

test("a closed dialog is back at 98%, so it grows again when it reopens", async () => {
  const app = await start(false);
  await app.host.send("toggle", null);
  await app.clock!.runFor(100);
  await app.host.send("toggle", null);
  expect(app.texts()).toContain("at 98%");
  await app.host.send("toggle", null);
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("full size");
});

test("a dialog closed before it grew stays at 98%", async () => {
  const app = await start(false);
  app.clock!.pause();
  await app.host.send("toggle", null);
  await app.host.send("toggle", null);
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("at 98%");
});

test("with less motion a dialog keeps its full size and only fades", async () => {
  const app = await start(true);
  expect(app.texts()).toContain("full size");
  await app.host.send("toggle", null);
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("full size");
});
