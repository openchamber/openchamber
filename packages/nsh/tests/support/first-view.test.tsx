import { expect, open, test } from "nsh/test";
import type { App, OpenOptions } from "nsh/test";

type First = "nothing" | "window" | "never";

const HEALTH = "https://example.test/health";
const VIEW = "id:late-view";

const openLate = (first: First, options: OpenOptions = {}, from = "outside"): Promise<App> => open("./late-first-view-app.tsx", {
  platform: "macos",
  width: 1280,
  height: 800,
  network: { [HEALTH]: { body: "", delay: 500 } },
  ...options,
  host: { params: { first, from } },
});

test("open resolves only once an app that mounts late has drawn a view", async () => {
  const app = await openLate("nothing");
  expect(app.texts()).toEqual(["Drawn late"]);
});

test("an empty window is no view", async () => {
  const app = await openLate("window");
  expect(app.texts()).toEqual(["Drawn late"]);
});

test("an app that has nothing to draw opens too", async () => {
  const app = await openLate("never");
  expect(app.count(VIEW)).toBe(0);
});

test("an app still waiting for an answer at the limit opens empty and draws once it comes", async () => {
  const app = await openLate("nothing", { network: { [HEALTH]: { body: "", delay: 9000 } } });
  expect(app.count(VIEW)).toBe(0);
  await app.waitFor(VIEW, { timeout: 10000 });
});

test("on a manual clock open waits for a native call, which answers in real time", async () => {
  const pace = await openLate("never");
  const app = await openLate("window", {
    clock: {},
    modules: {
      "openchamber-native": {
        "Routes.request": async () => {
          await pace.wait(500);
          return { status: 200, headers: [], body: new Uint8Array() };
        },
      },
    },
  }, "server");
  expect(app.texts()).toEqual(["Drawn late"]);
});

test("on a manual clock an answer with a delay waits for the test", async () => {
  const app = await openLate("window", { clock: {} });
  expect(app.count(VIEW)).toBe(0);
  await app.clock.runFor(1000);
  expect(app.count(VIEW)).toBe(1);
});
