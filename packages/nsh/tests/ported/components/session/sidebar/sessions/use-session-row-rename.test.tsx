import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { headless } from "../../../../../helpers/open-unit";
import { ROW_RENAME_KEY } from "./use-session-row-rename-keys";

const logOf = (app: App): string[] => JSON.parse(app.storage()[ROW_RENAME_KEY] ?? "[]");

async function startEditing() {
  const app = await open("./use-session-row-rename-app.tsx", { platform: "macos" });
  await app.press("id:edit");
  await app.waitUntil(() => logOf(app).includes("focus"));
  return app;
}

describe("useSessionRowRename", () => {
  test("starting a rename focuses the field and selects the whole title", async () => {
    const app = await startEditing();
    expect(logOf(app).filter((entry) => entry.startsWith("select:"))).toEqual(["select:0:9"]);
    if (!headless(app)) await app.waitUntil(() => logOf(app).includes("selection:0:9"));
    expect(logOf(app).filter((entry) => entry.startsWith("save:"))).toEqual([]);
  });

  test("focus leaving the rename form saves the current draft once", async () => {
    const app = await startEditing();
    await app.type("id:input", "New title");
    const draft = app.value("id:input");
    expect(draft).not.toBe("Old title");
    await app.keyboard.press("tab");
    await app.waitUntil(() => logOf(app).some((entry) => entry.startsWith("save:")));
    expect(logOf(app).filter((entry) => entry.startsWith("save:"))).toEqual([`save:${draft}`]);
    expect(app.count("id:form")).toBe(0);
  });

  test("outside the rename there is nothing to save", async () => {
    const app = await open("./use-session-row-rename-app.tsx", { platform: "macos" });
    await app.type("id:outside", "Elsewhere");
    await app.keyboard.press("tab");
    expect(logOf(app)).toEqual([]);
  });
});
