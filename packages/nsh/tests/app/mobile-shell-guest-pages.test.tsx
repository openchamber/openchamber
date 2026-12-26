import { describe, expect, open, test } from "nsh/test";

const start = () => open("./mobile-shell-guest-pages-app.tsx");
const page = "id:ms-guest-page";

describe("extension pages on the phone", () => {
  test("More lists the pages that opted into the phone, and Close returns to the drawer", async () => {
    const app = await start();
    await app.press("id:ms-header-sessions");
    await app.waitFor("id:ms-sessions-more");
    await app.press("id:ms-sessions-more");
    await app.waitFor("id:ms-sessions-guest-sheet");
    expect(app.count("id:ms-sessions-guest-charts")).toBe(1);
    expect(app.count("id:ms-sessions-guest-wide")).toBe(0);
    expect(app.count("id:ms-sessions-guest-waiting")).toBe(0);
    expect(app.texts()).toContain("Budget sheet");
    await app.press("id:ms-sessions-guest-sheet");
    await app.waitFor("id:ms-guest-page-title");
    await app.press("id:ms-guest-page-close");
    await app.waitUntil(() => app.count(page) === 0);
    expect(app.count("id:ms-sessions-close")).toBe(1);
  });

  test("a page with unsaved changes asks before Close: Stay keeps it, Leave closes it", async () => {
    const app = await start();
    await app.press("id:edit-soon");
    await app.waitFor("id:ms-guest-page-close");
    await app.press("id:ms-guest-page-close");
    await app.waitFor("id:guest-page-leave-popup");
    expect(app.texts()).toContain("Row 4 is not saved");
    await app.press("id:guest-page-leave-stay");
    await app.waitUntil(() => app.count("id:guest-page-leave-popup") === 0);
    expect(app.count(page)).toBe(1);
    await app.press("id:ms-guest-page-close");
    await app.waitFor("id:guest-page-leave-leave");
    await app.press("id:guest-page-leave-leave");
    await app.waitUntil(() => app.count(page) === 0);
  });

  test("a request for a workspace tab waits for the answer about unsaved changes", async () => {
    const app = await start();
    await app.press("id:ask-files");
    await app.waitFor("id:guest-page-leave-stay");
    expect(app.count("id:ms-workspace-close")).toBe(0);
    await app.press("id:guest-page-leave-stay");
    await app.waitFor("text:asked:false");
    expect(app.count(page)).toBe(1);
    expect(app.count("id:ms-workspace-close")).toBe(0);
  });

  test("the link of a page notice waits for the answer about unsaved changes, then opens the workspace", async () => {
    const app = await start();
    await app.press("id:ask-pages");
    await app.waitFor("id:guest-page-leave-leave");
    expect(app.count("id:ms-workspace-close")).toBe(0);
    await app.press("id:guest-page-leave-leave");
    await app.waitFor("id:ms-workspace-close");
    await app.waitUntil(() => app.count(page) === 0);
  });

  test("an extension's dialog opens over the shell and Close ends it", async () => {
    const app = await start();
    await app.press("id:ask-extension");
    await app.waitFor("role:dialog[Sheet]");
    await app.press("role:dialog[Sheet] >> role:button[Close]");
    await app.waitFor("role:dialog[Sheet]", { state: "gone" });
  });

  test("the link of a page notice closes an extension's dialog", async () => {
    const app = await start();
    await app.press("id:ask-extension-then-pages");
    await app.waitFor("role:dialog[Sheet]");
    await app.waitFor("id:ms-workspace-close");
    await app.waitFor("role:dialog[Sheet]", { state: "gone" });
  });

  test("the link of a page notice closes an open preview", async () => {
    const app = await start();
    await app.press("id:preview-then-pages");
    await app.waitFor("id:preview");
    await app.waitFor("id:ms-workspace-close");
    await app.waitFor("id:preview", { state: "gone" });
  });

  test("the page closes when its extension leaves the catalog", async () => {
    const app = await start();
    await app.press("id:remove-soon");
    await app.waitFor(page);
    await app.waitUntil(() => app.count(page) === 0);
  });
});
