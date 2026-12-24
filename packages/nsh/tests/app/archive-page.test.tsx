import { describe, expect, open, test } from "nsh/test";

const openApp = () => open("./archive-page-app.tsx", { width: 1000, height: 760, platform: "macos" });

for (const layout of ["page", "phone"] as const) {
  describe(`archived chats, ${layout} layout`, () => {
    test("lists what can be restored on its own, the deleted space and the archived worktree", async () => {
      const app = await openApp();
      await app.press("id:load");
      await app.press(`id:${layout}`);
      await app.waitFor("id:archive-row-ses_plain");
      expect(app.texts()).toContain("Child of an open chat");
      expect(app.texts()).not.toContain("Child of an archived chat");
      expect(app.texts()).toContain("Lab");
      expect(app.count("id:archive-restore-ses_space")).toBe(0);
      await app.press("id:archive-bucket-/work/app");
      await app.waitFor("id:archive-worktree-wt1");
      expect(app.texts()).toContain("Old worktree");
      expect(app.count("id:archive-row-ses_tree")).toBe(1);
      expect(app.count("id:archive-row-ses_space")).toBe(0);
    });

    test("search finds an archived chat by its title", async () => {
      const app = await openApp();
      await app.press("id:load");
      await app.press(`id:${layout}`);
      await app.waitFor("id:archive-row-ses_plain");
      await app.type("id:archive-search-input", "plain");
      await app.waitFor("id:archive-result-ses_plain");
      expect(app.count("id:archive-result-ses_child")).toBe(0);
      expect(app.count("id:archive-hit-ses_plain-meta-project")).toBe(1);
      expect(app.count("id:archive-hit-ses_plain-meta-date")).toBe(layout === "page" ? 1 : 0);
    });

    test("a list that failed to load says so", async () => {
      const app = await openApp();
      await app.press("id:fail");
      await app.press(`id:${layout}`);
      await app.waitUntil(() => app.texts().includes("Could not refresh sessions."));
    });

    test("a chat being removed leaves the list at once and comes back when the removal fails", async () => {
      const app = await openApp();
      await app.press("id:load");
      await app.press(`id:${layout}`);
      await app.waitFor("id:archive-row-ses_plain");
      await app.press("id:hide");
      await app.waitUntil(() => app.count("id:archive-row-ses_plain") === 0);
      await app.press("id:release");
      await app.waitFor("id:archive-row-ses_plain");
    });
  });
}

test("a phone draws the archive at React's phone text size", async () => {
  const app = await open("./archive-page-app.tsx", { width: 390, height: 844, platform: "ios" });
  await app.press("id:load");
  await app.press("id:phone");
  await app.waitFor("id:archive-row-ses_plain");
  expect(app.layout("id:archive-count")?.height).toBe(23);
});
