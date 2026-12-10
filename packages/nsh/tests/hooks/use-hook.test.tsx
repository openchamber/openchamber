import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { HOSTS, RUNS_KEY } from "./use-hook-keys";

type Record = { runs: { [name: string]: number }; requests: string[] };

const openApp = async () => {
  const app = await open("./use-hook-app.tsx", { platform: "macos", width: 1280, height: 4000, clock: {} });
  await app.clock?.runFor(300);
  return app;
};

const read = (app: App): Record => JSON.parse(app.storage()[RUNS_KEY] ?? '{"runs":{},"requests":[]}');

const changed = (before: Record["runs"], after: Record["runs"]) =>
  Object.keys(after)
    .filter((name) => (after[name] ?? 0) !== (before[name] ?? 0))
    .sort();

async function step(app: App, button: string, wait = 0) {
  const before = read(app).runs;
  const work = app.workCounts();
  await app.press(`id:${button}`);
  if (wait > 0) await app.clock?.runFor(wait);
  const reran = changed(before, read(app).runs);
  const after = app.workCounts();
  console.log(`hooks ${button}: reran [${reran.join(", ")}], commits ${after.commits - work.commits}, text measures ${after.textMeasures - work.textMeasures}`);
  return reran;
}

describe("packages/ui hooks hosted by useHook", () => {
  test("each host renders once, runs its effect after its delay and asks once", async () => {
    const app = await openApp();
    const { runs, requests } = read(app);
    expect(requests.length).toBe(HOSTS);
    for (let index = 0; index < HOSTS; index++) expect(runs[`render-${index}`]).toBe(1);
    expect(app.texts()).toContain("3:none");
  });

  test("an answer re-renders only the host that asked", async () => {
    const app = await openApp();
    expect(await step(app, "resolve-3")).toEqual(["render-3", "view-3"]);
    expect(app.texts()).toContain("3:repo:/repo/3");
  });

  test("a changed argument re-renders its host alone, and the answer to the old argument is dropped", async () => {
    const app = await openApp();
    expect(await step(app, "move-5", 300)).toEqual(["render-5", "request"]);
    expect(read(app).requests.filter((directory) => directory.startsWith("/repo/5"))).toEqual(["/repo/5", "/repo/5b"]);
    expect(await step(app, "resolve-5-old")).toEqual([]);
    expect(app.texts()).toContain("5:none");
    expect(await step(app, "resolve-5-new")).toEqual(["render-5", "view-5"]);
    expect(app.texts()).toContain("5:repo:/repo/5b");
  });

  test("an answer that arrives after a runtime switch is dropped", async () => {
    const app = await openApp();
    await app.press("id:runtime-b");
    await step(app, "resolve-7");
    expect(app.texts()).toContain("7:none");
  });

  test("state set by a hook's own handler re-renders that hook alone", async () => {
    const app = await openApp();
    expect(await step(app, "open-menu")).toEqual(["render-menu"]);
    expect(app.texts()).toContain("menu:true");
    expect(await step(app, "close-menu")).toEqual(["render-menu"]);
    expect(app.texts()).toContain("menu:false");
  });

  test("a store change outside a hook's selector re-renders nothing", async () => {
    const app = await openApp();
    expect(await step(app, "pick-b")).toEqual([]);
    expect(await step(app, "pick-a")).toEqual(["render-avatar"]);
    expect(app.texts()).toContain("avatar:bear");
  });

  test("a provided context reaches the hook, follows its accessor, and an unprovided one gives its default", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("theme:light:default");
    expect(await step(app, "theme-dark")).toEqual(["render-theme"]);
    expect(app.texts()).toContain("theme:dark:default");
  });

  test("a thousand streamed updates no hook reads render no hook", async () => {
    const app = await openApp();
    const started = Date.now();
    expect(await step(app, "stream-1000")).toEqual([]);
    console.log(`hooks stream-1000: ${Date.now() - started} ms for the press`);
    expect(app.texts()).toContain("stream:1000");
  });
});
