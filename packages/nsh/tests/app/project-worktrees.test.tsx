import { describe, expect, open, test } from "nsh/test";

const WORKTREE = "/work/trees/feature";
const openApp = () => open("./project-worktrees-app.tsx", { width: 900, height: 700 });

describe("a project's worktrees", () => {
  test("a read that failed offline runs again once connected, and the app then knows the worktree", async () => {
    const app = await openApp();
    await app.waitUntil(() => app.texts().includes("discovery:error"));
    expect(app.texts()).toContain("known:");
    await app.press("id:connect");
    await app.waitUntil(() => app.texts().includes("discovery:ready"));
    expect(app.texts()).toContain(`known:${WORKTREE}`);
  });

  test("the page lists them, and deleting one takes its chats and their children", async () => {
    const app = await openApp();
    await app.press("id:connect");
    await app.waitFor("id:section-worktree-0-path");
    expect(app.texts()).toContain("feature");
    await app.press("id:section-worktree-0-delete");
    await app.waitUntil(() => app.texts().includes("deletion:worktree feature child,inside"));
  });
});
