import { expect, open, test } from "nsh/test";

const start = () => open("./drawer-slide-app.tsx", { platform: "macos", width: 400, height: 200, clock: {} });

test("an opened drawer is visible at once and reports its slide a few frames later", async () => {
  const app = await start();
  expect(app.texts()).toContain("hidden waiting");
  await app.host.send("open", true);
  expect(app.texts()).toContain("visible waiting");
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("visible started");
});

test("a drawer closed before its slide started never starts, and hides once it is away", async () => {
  const app = await start();
  await app.host.send("open", true);
  await app.host.send("open", false);
  await app.clock!.runFor(100);
  expect(app.texts()).toContain("visible waiting");
  await app.clock!.runFor(400);
  expect(app.texts()).toContain("hidden waiting");
});
