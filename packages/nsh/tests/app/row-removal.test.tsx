import { describe, expect, open, test } from "nsh/test";

const PARENT_REMOVED = "ses_parent+ses_child+ses_workflow";

async function archiveThen(mode: "ask" | "silent", changes: readonly string[]) {
  const app = await open("./row-removal-app.tsx", { width: 400, height: 700, platform: "macos" });
  await app.press(`id:${mode}`);
  await app.press("label:Archive");
  for (const change of changes) await app.press(change);
  expect(app.texts()).toContain("removed:");
  await app.press("id:finish");
  await app.waitUntil(() => app.texts().includes("settled"));
  return app;
}

describe("archiving a row whose children are still loading", () => {
  for (const change of ["unmount", "reuse"]) {
    test(`${change} without a question: the chosen chat is archived with its children`, async () => {
      const app = await archiveThen("silent", [`id:${change}`]);
      expect(app.texts()).toContain(`removed:${PARENT_REMOVED}`);
    });

    test(`${change} with a question: nothing is asked or archived`, async () => {
      const app = await archiveThen("ask", [`id:${change}`]);
      expect(app.count("role:dialog")).toBe(0);
      expect(app.texts()).toContain("removed:");
    });
  }

  test("a row that stays asks once its children are loaded", async () => {
    const app = await archiveThen("ask", []);
    expect(app.count("role:dialog")).toBe(1);
    expect(app.texts()).toContain("removed:");
  });

  test("the choice to ask is the one made when Archive was pressed", async () => {
    const app = await archiveThen("silent", ["id:ask"]);
    expect(app.count("role:dialog")).toBe(0);
    expect(app.texts()).toContain(`removed:${PARENT_REMOVED}`);
  });

  test("archiving the next chat in a reused row keeps the first one going", async () => {
    const app = await archiveThen("silent", ["id:reuse", "label:Archive"]);
    expect(app.texts()).toContain(`removed:${PARENT_REMOVED},ses_single`);
  });

  test("a second press on the same chat archives it once", async () => {
    const app = await archiveThen("silent", ["label:Archive"]);
    expect(app.texts()).toContain(`removed:${PARENT_REMOVED}`);
  });

  for (const mode of ["silent", "ask"] as const) {
    test(`another server cancels the archive, ${mode}`, async () => {
      const app = await archiveThen(mode, ["id:server"]);
      expect(app.count("role:dialog")).toBe(0);
      expect(app.texts()).toContain("removed:");
    });
  }

  test("another server cancels the archive of a row that is gone", async () => {
    const app = await archiveThen("silent", ["id:unmount", "id:server"]);
    expect(app.texts()).toContain("removed:");
  });
});
