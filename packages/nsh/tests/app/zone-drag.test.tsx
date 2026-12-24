import { expect, open, test } from "nsh/test";

const start = async (rtl = false) => {
  const app = await open("./zone-drag-app.tsx", { platform: "macos", width: 1200, height: 700, host: { params: { rtl: String(rtl) } } });
  await app.waitFor("id:rail-surface-git");
  expect(app.texts()).toContain("git right");
  return app;
};

test("a rail icon dragged to the left edge moves its panel there", async () => {
  const app = await start();
  await app.drag("id:rail-surface-git", { x: -1140 });
  await app.waitFor("text:git left");
  expect(app.count("id:drop")).toBe(0);
});

test("a panel dragged by its header moves to the zone under the pointer", async () => {
  const app = await start();
  await app.drag("id:panel-header", { x: -500, y: 600 });
  await app.waitFor("text:git bottom");
});

test("a drag that starts on a header button leaves the panel where it is", async () => {
  const app = await start();
  await app.drag("id:panel-close", { x: -500, y: 600 });
  expect(app.count("id:drop")).toBe(0);
  expect(app.texts()).toContain("git right");
});

test("right to left, the physical right edge is the left zone", async () => {
  const app = await start(true);
  await app.waitUntil(() => (app.layout("id:rail")?.x ?? 999) < 100);
  await app.drag("id:rail-surface-git", { x: 1140 });
  await app.waitFor("text:git left");
});

test("a rail icon dragged along the rail changes its place and leaves the panel alone", async () => {
  const app = await start();
  const place = (id: string) => (app.texts().find((text) => text.startsWith("order ")) ?? "").split(" ").indexOf(id);
  await app.drag("id:rail-surface-editor", { y: 40 });
  await app.waitUntil(() => place("editor") >= 0 && place("editor") > place("terminal"));
  expect(app.texts()).toContain("git right");
});

test("a rail icon dropped after another session was opened opens its panel in the session it was taken from", async () => {
  const app = await start();
  await app.dragAndHold("id:rail-surface-terminal", { x: -1140 });
  await app.press("id:other-session");
  await app.drop();
  await app.waitFor("text:tabs /repo:git+terminal");
});

test("a closed panel that stays mounted leaves its whole edge free to drop on", async () => {
  const app = await open("./zone-drag-app.tsx", { platform: "macos", width: 1200, height: 700, host: { params: { surface: "notes" } } });
  await app.waitFor("id:rail-surface-git");
  await app.host.send("close-panel", null);
  await app.waitUntil(() => app.layout("id:panel")?.width === 6);
  expect(app.texts()).toContain("git left");
  await app.drag("id:rail-surface-git", { x: -120 });
  await app.waitFor("text:git right");
});
