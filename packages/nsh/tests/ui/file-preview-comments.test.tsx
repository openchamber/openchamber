import { describe, expect, open, test } from "nsh/test";

import { withoutListMarkers } from "../../src/ui/file-preview-comment-menu";

const PILL = "id:preview-comment-button";
const openApp = () => open("./file-preview-comments-app.tsx", { platform: "macos", width: 1000, height: 700 });

describe("comments on the words selected in a file preview", () => {
  test("a selection shows Comment, and clearing it takes Comment away", async () => {
    const app = await openApp();
    expect(app.count(PILL)).toBe(0);
    await app.keyboard.press("f8");
    await app.waitFor(PILL);
    await app.keyboard.press("f9");
    await app.waitUntil(() => app.count(PILL) === 0);
  });

  test("the comment is attached with the file, the lines and the words without the list's marker", async () => {
    const app = await openApp();
    await app.keyboard.press("f8");
    await app.press(PILL);
    await app.type("id:preview-comment-input-text-field", "which dogs?");
    await app.press("id:preview-comment-input-save");
    await app.waitUntil(() => app.texts().includes("attached file-quote|docs/guide.md|3|3|Dogs like long walks|which dogs?"));
    expect(app.count("id:preview-comment-input")).toBe(0);
    expect(app.count(PILL)).toBe(0);
  });

  test("a press elsewhere closes an empty field and keeps a typed one", async () => {
    const app = await openApp();
    await app.keyboard.press("f8");
    await app.press(PILL);
    await app.press("id:elsewhere");
    await app.waitUntil(() => app.count("id:preview-comment-input") === 0);
    await app.keyboard.press("f8");
    await app.press(PILL);
    await app.type("id:preview-comment-input-text-field", "keep");
    await app.press("id:elsewhere");
    expect(app.count("id:preview-comment-input")).toBe(1);
  });

  test("the markers of a list leave the quote", () => {
    const file = "1. one\n1. **two**\n   - nested\n- [x] done\n\nplain 3. text\n";
    expect(withoutListMarkers("1. one\n2. two\n  ◦ nested\n☑ done\nplain 3. text", file)).toBe("one\ntwo\nnested\ndone\nplain 3. text");
  });

  test("a number written in a heading, a paragraph or code stays in the quote", () => {
    const file = "## 1. **Setup**\n\n1. Setup the cage\n\nSee step 2. Feed\n\n```\n1. install\n```\n\n3. After the code\n";
    expect(withoutListMarkers("1. Setup", file)).toBe("1. Setup");
    expect(withoutListMarkers("2. Feed", file)).toBe("2. Feed");
    expect(withoutListMarkers("1. install", file)).toBe("1. install");
    expect(withoutListMarkers("1. Setup\n1. Setup the cage\n3. After the code", file)).toBe("1. Setup\nSetup the cage\nAfter the code");
  });
});
