import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const says = (app: App, line: string) => app.waitUntil(() => app.texts().includes(line));

const start = async (dirty = true) => {
  const app = await open("./guest-page-leave-app.tsx", { platform: "macos", width: 800, height: 700 });
  await app.waitFor("id:hello");
  await app.press("id:hello");
  await app.press("id:greet");
  await says(app, "ready:true");
  if (dirty) await app.press("id:dirty");
  return app;
};

describe("an extension page with unsaved changes", () => {
  test("asks before anything takes its place, and Stay keeps it", async () => {
    const app = await start();
    await app.press("id:go");
    await app.waitFor("id:leave-popup");
    expect(app.texts()).toContain("Leave with unsaved changes?");
    expect(app.texts()).toContain("Budget sheet has unsaved changes. Leaving this page will discard them.");
    expect(app.texts()).toContain("Row 4 is not saved");
    await app.press("id:leave-stay");
    await app.waitUntil(() => app.count("id:leave-popup") === 0);
    expect(app.texts()).toContain("open:sheet");
    expect(app.texts()).not.toContain("left");
  });

  test("Leave closes the page and goes on", async () => {
    const app = await start();
    await app.press("id:go");
    await app.waitFor("id:leave-popup");
    await app.press("id:leave-leave");
    await says(app, "left");
    await says(app, "open:none");
    expect(app.count("id:leave-popup")).toBe(0);
  });

  for (const [name, action] of [["was saved", "clean"], ["loaded another document", "reload"]] as const) {
    test(`does not ask once the page ${name}`, async () => {
      const app = await start();
      await app.press(`id:${action}`);
      await app.press("id:go");
      await says(app, "left");
      expect(app.count("id:leave-popup")).toBe(0);
    });
  }

  for (const action of ["close", "remove"] as const) {
    test(`does not ask when the extension goes by itself: ${action}`, async () => {
      const app = await start();
      await app.press(`id:${action}`);
      await says(app, "open:none");
      expect(app.count("id:leave-popup")).toBe(0);
    });
  }

  test("a page opened again stays open", async () => {
    const app = await start(false);
    await app.press("id:go");
    await says(app, "open:none");
    await app.press("id:open");
    await says(app, "open:sheet");
    await app.press("id:dirty");
    await app.press("id:go");
    await app.waitFor("id:leave-popup");
    expect(app.texts()).toContain("open:sheet");
  });
});
