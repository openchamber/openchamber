import { describe, expect, open, test } from "nsh/test";

const start = (reducedMotion = false) => open("./size-motion-app.tsx", { platform: "macos", width: 900, height: 3400, clock: {}, reducedMotion });
type App = Awaited<ReturnType<typeof start>>;
const text = (app: App, id: string): string => app.texts().find((line) => line.startsWith(`${id} `))?.slice(id.length + 1) ?? "";
const played = (app: App) => JSON.parse(text(app, "played"));
const ring = (app: App) => JSON.parse(text(app, "ring"));
const GLIDE = { type: "bezier", duration: 200, bezier: [0.22, 1, 0.36, 1] };

describe("size transitions", () => {
  test("a new size glides on the given curve and the first one does not", async () => {
    const app = await start();
    expect(played(app)).toEqual([]);
    await app.press("id:to-70");
    expect(played(app)).toEqual([GLIDE]);
    await app.press("id:to-70");
    expect(played(app)).toEqual([GLIDE]);
  });

  test("a size that appears or goes away does not glide", async () => {
    const app = await start();
    await app.press("id:to-none");
    await app.press("id:to-70");
    expect(played(app)).toEqual([]);
  });

  test("a held size follows at once and glides again after the hold", async () => {
    const app = await start();
    await app.press("id:hold");
    await app.press("id:to-70");
    await app.press("id:hold");
    expect(played(app)).toEqual([]);
    await app.press("id:to-20");
    expect(played(app)).toEqual([GLIDE]);
  });

  test("nothing glides under reduced motion", async () => {
    const app = await start(true);
    await app.press("id:to-70");
    expect(played(app)).toEqual([]);
    expect(ring(app)).toMatchObject({ percent: 70, mix: 1 });
  });

  test("the usage bar and the file tree end at their new widths", async () => {
    const app = await start();
    expect(app.layout("id:bar-fill")?.width).toBe(40);
    expect(app.layout("id:tree")?.width).toBe(240);
    await app.press("id:to-70");
    await app.press("id:tree-toggle");
    await app.clock?.runFor(400);
    expect(app.layout("id:bar-fill")?.width).toBe(140);
    expect(app.layout("id:tree")?.width ?? 0).toBe(0);
  });
});

describe("usage and context bars", () => {
  const bars = ["sources-window-5h", "sources-console-budgets-budget-bud_1", "models-model-muse-spark-1.3-contributor"].map((id) => `id:${id}-meter`);
  const widths = (app: App) => bars.map((bar) => app.layout(`${bar}-fill`)?.width ?? 0);
  const shares = (app: App) => bars.map((bar, index) => Math.round(widths(app)[index] / (app.layout(bar)?.width ?? 0) * 100));

  test("end at the new share when the usage changes", async () => {
    const app = await start();
    const context = app.layout("id:context-usage-fill")?.width ?? 0;
    expect(context).toBeGreaterThan(0);
    await app.press("id:to-90");
    await app.clock?.runFor(400);
    expect(shares(app)).toEqual([90, 90, 90]);
    expect(Math.round((app.layout("id:context-usage-fill")?.width ?? 0) / context * 10)).toBe(45);
  });

  test("another provider keeps the page and moves the same bar", async () => {
    const app = await start();
    const meter = "id:switched-window-5h-meter";
    const share = () => Math.round((app.layout(`${meter}-fill`)?.width ?? 0) / (app.layout(meter)?.width ?? 1) * 100);
    const top = app.layout(meter)?.y ?? 0;
    await app.scroll("id:switched", 40);
    await app.clock?.runFor(500);
    const scrolled = app.layout(meter)?.y ?? 0;
    expect(scrolled).toBeLessThan(top - 20);
    expect(share()).toBe(20);
    await app.press("id:to-codex");
    await app.clock?.runFor(400);
    expect(share()).toBe(60);
    expect(app.layout(meter)?.y).toBe(scrolled);
  });

  test("shows the remaining share when the display changes", async () => {
    const app = await start();
    expect(shares(app)).toEqual([20, 20, 20]);
    await app.press("id:to-remaining");
    await app.clock?.runFor(400);
    expect(shares(app)).toEqual([80, 80, 80]);
  });
});

describe("the context ring", () => {
  test("fills towards the new share over 300 ms on CSS's standard curve", async () => {
    const app = await start();
    await app.clock?.pause();
    await app.press("id:to-70");
    await app.clock?.runFor(150);
    const middle = ring(app);
    expect(middle.percent).toBeGreaterThan(45);
    expect(middle.percent).toBeLessThan(65);
    await app.clock?.runFor(250);
    expect(ring(app)).toMatchObject({ percent: 70, mix: 1 });
  });

  test("changes its colour on the way and turns back from where it is", async () => {
    const app = await start();
    await app.clock?.pause();
    await app.press("id:to-90");
    await app.clock?.runFor(150);
    const middle = ring(app);
    expect(middle).toMatchObject({ tone: "critical", under: "safe" });
    expect(middle.mix).toBeGreaterThan(0);
    await app.press("id:to-20");
    await app.clock?.runFor(20);
    expect(ring(app).percent).toBeGreaterThan(40);
    await app.clock?.runFor(400);
    expect(ring(app)).toMatchObject({ percent: 20, tone: "safe", mix: 1 });
  });

  test("a share that appears or goes away is there at once", async () => {
    const app = await start();
    await app.press("id:to-none");
    expect(ring(app)).toBe(null);
    await app.press("id:to-70");
    expect(ring(app)).toMatchObject({ percent: 70, mix: 1 });
  });
});
