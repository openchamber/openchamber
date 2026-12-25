import { expect, open, test } from "nsh/test";

const start = (platform: "web" | "ios", reducedMotion = false) => open("./dialog-sheet-slide-app.tsx", { platform, width: 390, height: 300, clock: {}, reducedMotion });

test("a sheet starts below the window over a clear backdrop and then comes in", async () => {
  const app = await start("web");
  app.clock!.pause();
  await app.host.send("toggle", null);
  expect(app.texts()).toEqual(["slides", "below the window", "backdrop clear"]);
  await app.clock!.runFor(100);
  expect(app.texts()).toEqual(["slides", "in place", "backdrop shown"]);
});

test("a closed sheet starts below the window again", async () => {
  const app = await start("web");
  await app.host.send("toggle", null);
  await app.clock!.runFor(100);
  await app.host.send("toggle", null);
  expect(app.texts()).toEqual(["slides", "below the window", "backdrop clear"]);
});

test("a sheet fades as a whole with less motion and outside the browser", async () => {
  expect((await start("web", true)).texts()).toContain("fades");
  expect((await start("ios")).texts()).toContain("fades");
});
