import { describe, expect, open, test } from "nsh/test";

const openApp = () => open("./transcript-selection-app.tsx", { platform: "macos", width: 1280, height: 800 });

describe("a comment on selected transcript text", () => {
  test("follows the text when pressing Comment cleared the selection first", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.press("id:deselect");
    await app.press("id:comment");
    expect(app.texts()).toContain("held 0");
    await app.press("id:move");
    await app.press("id:scrolled");
    await app.press("id:read");
    expect(app.texts()).toContain("place 80");
  });

  test("keeps its own rows and those of text selected meanwhile, and closing it leaves the newer selection", async () => {
    const app = await openApp();
    await app.press("id:select");
    await app.press("id:comment");
    await app.press("id:select-other");
    expect(app.texts()).toContain("held 0,2,3");
    await app.press("id:close");
    expect(app.texts()).toContain("held 2,3");
    expect(app.texts()).toContain("copied second");
  });
});
