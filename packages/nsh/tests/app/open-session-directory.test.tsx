import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const PROJECT = "/work/app";
const openApp = async () => {
  const app = await open("./open-session-directory-app.tsx", { width: 620, height: 620, platform: "macos" });
  await app.waitFor("id:read");
  return app;
};
const reads = (app: App, directory: string) => app.waitUntil(() => {
  const texts = app.texts();
  return texts.includes(`read:${directory}`) && texts.includes(`stored:${directory}`);
});
const expectFolder = async (app: App, id: string, directory: string) => {
  await app.press(`id:open-${id}`);
  await reads(app, directory);
};

test("a subchat outside every project reads its nearest parent's project folder, also through another outside subchat", async () => {
  const app = await openApp();
  await expectFolder(app, "outside", PROJECT);
  await expectFolder(app, "nested", PROJECT);
  await expectFolder(app, "main", PROJECT);
  await expectFolder(app, "outside", PROJECT);
});

test("a subchat inside the project and a chat without a parent keep their own folder", async () => {
  const app = await openApp();
  await expectFolder(app, "inside", `${PROJECT}/docs`);
  await expectFolder(app, "alone", "/elsewhere/alone");
});

test("a subchat in a worktree moves to its own folder once the worktree is known", async () => {
  const app = await openApp();
  await expectFolder(app, "worktree", PROJECT);
  await app.press("id:find-worktree");
  await reads(app, "/trees/app-fix");
});

test("the parent's row is marked while its open subchat has no row of its own", async () => {
  const app = await openApp();
  await app.press("id:open-main");
  expect(app.texts()).toContain("parent plain");
  await app.press("id:open-outside");
  await app.waitUntil(() => app.texts().includes("parent marked"));
  await app.press("id:unfold");
  await app.waitUntil(() => app.texts().includes("parent plain"));
});
