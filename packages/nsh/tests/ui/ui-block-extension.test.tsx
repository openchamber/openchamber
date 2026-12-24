import { describe, expect, open, test } from "nsh/test";

const start = () => open("./ui-block-extension-app.tsx", { platform: "macos", width: 600, height: 500 });

describe("an extension's block in a reply", () => {
  test("says the extensions are loading instead of calling the block invalid", async () => {
    const app = await start();
    expect(app.texts()).toContain("Loading");
    await app.press("id:read");
    await app.waitUntil(() => app.texts().includes("page 1 of desk on a1b2c3d4e5f6"));
    expect(app.texts()).not.toContain("Loading");
  });

  test("keeps its open page through new arguments and its own answer", async () => {
    const app = await start();
    await app.press("id:read");
    await app.waitUntil(() => app.texts().includes("given 42, answered nothing"));
    await app.press("id:change");
    await app.waitUntil(() => app.texts().includes("given 43, answered nothing"));
    await app.press("id:pane-answer");
    await app.waitUntil(() => app.texts().includes("given 43, answered Picked"));
    expect(app.texts()).toContain("page 1 of desk on a1b2c3d4e5f6");
    expect(app.texts().some((text) => text.startsWith("sent ") && text.includes("Picked"))).toBe(true);
  });

  test("keeps its open page while a note is written beside it", async () => {
    const app = await start();
    await app.press("id:read");
    await app.waitUntil(() => app.texts().includes("page 1 of desk on a1b2c3d4e5f6"));
    await app.press("Add a note");
    await app.type("label:Note", "Later, please");
    await app.waitUntil(() => app.count("Send") > 0);
    expect(app.texts()).toContain("page 1 of desk on a1b2c3d4e5f6");
  });
});
