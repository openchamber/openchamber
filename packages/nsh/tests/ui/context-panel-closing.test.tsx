import { expect, open, test } from "nsh/test";

const start = (reducedMotion: boolean) => open("./context-panel-closing-app.tsx", { platform: "macos", width: 900, height: 600, clock: {}, reducedMotion });

test("a closed panel keeps its contents until they have faded, out of reach", async () => {
  const app = await start(false);
  expect(app.texts()).toContain("mounted 1");
  await app.host.send("toggle", null);
  await app.clock!.runFor(200);
  expect(app.texts()).toContain("mounted 1");
  expect(app.count("id:panel-close")).toBe(0);
  expect(app.layout("id:panel")?.width).toBe(6);
  await app.clock!.runFor(800);
  expect(app.texts()).toContain("mounted 0");
});

test("a panel opened again while it closes keeps its contents", async () => {
  const app = await start(false);
  await app.host.send("toggle", null);
  await app.clock!.runFor(200);
  await app.host.send("toggle", null);
  await app.clock!.runFor(1000);
  expect(app.texts()).toContain("mounted 1");
  expect(app.count("id:panel-close")).toBe(1);
});

test("a closed panel drops its contents at once with less motion", async () => {
  const app = await start(true);
  await app.host.send("toggle", null);
  await app.clock!.runFor(20);
  expect(app.texts()).toContain("mounted 0");
});

test("a closed panel keeps Project knowledge mounted, out of sight and reach", async () => {
  const app = await start(false);
  await app.host.send("notes", null);
  const built = app.texts().find((text) => text.startsWith("built "));
  await app.host.send("toggle", null);
  await app.clock!.runFor(1000);
  expect(app.texts()).toContain("mounted 1");
  expect(app.count("id:panel-close")).toBe(0);
  await app.host.send("toggle", null);
  await app.clock!.runFor(1000);
  expect(app.texts()).toContain("mounted 1");
  expect(app.count("id:panel-close")).toBe(1);
  expect(app.texts()).toContain(built!);
});
