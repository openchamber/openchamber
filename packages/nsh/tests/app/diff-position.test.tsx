import { expect, open, test } from "nsh/test";

const start = async () => {
  const app = await open("./diff-position-app.tsx", { platform: "macos", width: 800, height: 600 });
  await app.waitFor("id:file-1");
  await app.wait(300);
  return app;
};
const liveRows = (app: Awaited<ReturnType<typeof start>>) =>
  Number(app.texts().find((text) => text.startsWith("live "))?.slice("live ".length));

test("only the files near the viewport are drawn, and a target far below is drawn and put at the top", async () => {
  const app = await start();
  expect(liveRows(app)).toBeLessThan(40);
  expect(app.count("id:file-70")).toBe(0);

  await app.press("id:target");
  await app.waitFor("id:file-70");
  await app.wait(500);
  const viewport = app.layout("id:viewport");
  const target = app.layout("id:file-70");
  expect(Math.abs((target?.y ?? 0) - (viewport?.y ?? 0))).toBeLessThanOrEqual(1);
  expect(liveRows(app)).toBeLessThan(60);
});

test("a file above the viewport that grows leaves the files being read where they are", async () => {
  const app = await start();
  await app.press("id:target");
  await app.waitFor("id:file-70");
  await app.wait(500);
  const before = app.layout("id:file-72")?.y;
  expect(before).toBeGreaterThan(0);

  await app.press("id:grow");
  await app.wait(500);
  expect(app.layout("id:file-0")?.height).toBe(550);
  expect(Math.abs((app.layout("id:file-72")?.y ?? 0) - (before ?? 0))).toBeLessThanOrEqual(1);
});

test("a target the list is too short to reach goes to the top once its diff makes the list longer", async () => {
  const app = await start();
  await app.press("id:last");
  await app.waitFor("id:file-99");
  await app.wait(500);
  const top = app.layout("id:viewport")?.y ?? 0;
  expect((app.layout("id:file-99")?.y ?? 0) - top).toBeGreaterThan(100);

  await app.press("id:open-last");
  await app.wait(500);
  expect(Math.abs((app.layout("id:file-99")?.y ?? 0) - top)).toBeLessThanOrEqual(1);
});

test("a target asked for after the list was made again goes to the top, though the old list stood there", async () => {
  const app = await start();
  await app.press("id:target");
  await app.waitFor("id:file-70");
  await app.wait(500);
  await app.press("id:rebuild");
  await app.press("id:target");
  await app.waitFor("id:file-70");
  await app.wait(500);
  expect(Math.abs((app.layout("id:file-70")?.y ?? 0) - (app.layout("id:viewport")?.y ?? 0))).toBeLessThanOrEqual(1);
});
