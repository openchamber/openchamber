import { expect, open, test } from "nsh/test";

const ALPHA = "text:Chat in alpha";
const BETA = "text:Chat in beta";
const start = async () => {
  const app = await open("./sidebar-project-folds-app.tsx", { width: 900, height: 760, platform: "macos" });
  await app.waitFor(BETA);
  expect(app.count(ALPHA)).toBe(0);
  return app;
};

test("the folds saved on the server replace this device's once the project list arrives, and nothing is written back", async () => {
  const app = await start();
  await app.press("id:settings-arrive");
  await app.waitFor(ALPHA);
  await app.waitUntil(() => app.count(BETA) === 0);
  expect(app.texts()).toContain("count:0");
});

test("folding a project after the list arrived saves every project's state on the server", async () => {
  const app = await start();
  await app.press("id:settings-arrive");
  await app.waitFor(ALPHA);
  await app.press("text:alpha");
  await app.waitUntil(() => app.count(ALPHA) === 0);
  await app.waitUntil(() => app.texts().includes("writes:alpha,beta"));
  await app.press("text:beta");
  await app.waitFor(BETA);
  await app.waitUntil(() => app.texts().includes("writes:alpha,beta|alpha"));
});

test("a fold made before the list arrives wins over it and is saved then", async () => {
  const app = await start();
  await app.press("text:alpha");
  await app.waitFor(ALPHA);
  await app.press("text:alpha");
  await app.waitUntil(() => app.count(ALPHA) === 0);
  expect(app.texts()).toContain("count:0");
  await app.press("id:settings-arrive");
  await app.waitUntil(() => app.count(BETA) === 0);
  await app.waitUntil(() => app.texts().includes("writes:alpha,beta"));
  expect(app.count(ALPHA)).toBe(0);
});

test("a device that knew no projects opens with the folds saved on the server", async () => {
  const app = await open("./sidebar-project-folds-app.tsx", { width: 900, height: 760, platform: "macos", host: { params: { known: "false" } } });
  await app.waitFor("id:sb-empty-projects");
  await app.press("id:settings-arrive");
  await app.waitFor(ALPHA);
  await app.waitFor("text:beta");
  expect(app.count(BETA)).toBe(0);
  expect(app.texts()).toContain("count:0");
});

test("Collapse all before the list arrives folds the projects the list brings, and opening one after it still counts", async () => {
  const app = await start();
  await app.press("id:collapse-all");
  await app.waitUntil(() => app.count(BETA) === 0);
  await app.press("text:alpha");
  await app.waitFor(ALPHA);
  await app.press("id:settings-arrive");
  await app.waitUntil(() => app.texts().includes("writes:beta"));
  expect(app.count(ALPHA)).toBe(1);
  expect(app.count(BETA)).toBe(0);
});
