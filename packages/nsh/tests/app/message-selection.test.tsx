import { describe, expect, open, test } from "nsh/test";

import { markdownToHtml } from "../../src/lib/markdown-html";
import { probeCount } from "../helpers/open-unit";

const openApp = (scenario = "complete") =>
  open("./message-selection-app.tsx", { platform: "macos", width: 900, height: 600, host: { params: { case: scenario } } });

describe("copying selected messages", () => {
  test("Shift selects every message between, and the copy reads older history, labels it and repairs links and fences", async () => {
    const app = await openApp();
    await app.press("id:begin-first");
    await app.press("id:range");
    await app.waitFor("text:6 selected");
    await app.press("id:bar-markdown");
    await app.waitUntil(() => app.texts().includes("not selecting"));
    expect(app.clipboard()).toBe([
      "**User**\n\nOne", "**Assistant**\n\n```js\nopen\n```", "**User**\n\nTwo", "**Assistant**\n\nSecond",
      "**User**\n\nThree", "**Assistant**\n\nSee [docs](https://example.com)",
    ].join("\n\n---\n\n"));
    expect(probeCount(app, "read:older")).toBe(1);
  });

  test("the image is drawn from the same messages, and a saved selection ends", async () => {
    const app = await openApp();
    await app.press("id:begin-first");
    await app.press("id:range");
    await app.press("id:bar-image");
    await app.waitUntil(() => app.texts().includes("not selecting"));
    expect(probeCount(app, "image:u1:6")).toBe(1);
  });

  test("a selection whose image could not be drawn stays", async () => {
    const app = await openApp("image-failed");
    await app.press("id:begin-last");
    await app.press("id:bar-image");
    await app.waitUntil(() => probeCount(app, "image:a3:1") === 1);
    expect(app.texts()).toContain("selecting");
  });

  test("messages found in the newest page are copied without reading older history", async () => {
    const app = await openApp();
    await app.press("id:begin-last");
    await app.press("id:bar-markdown");
    await app.waitUntil(() => app.texts().includes("not selecting"));
    expect(probeCount(app, "read:newest")).toBe(1);
    expect(probeCount(app, "read:older")).toBe(0);
  });

  test("a selection changed while older history loads stays, and the copy is what was selected when it was asked for", async () => {
    const app = await openApp("changed");
    await app.press("id:begin-first");
    await app.press("id:range");
    await app.press("id:bar-markdown");
    await app.waitFor("text:5 selected");
    await app.waitUntil(() => app.clipboard()?.includes("See [docs]") === true);
    expect(app.texts()).toContain("selecting");
  });

  test("a message gone from the whole history leaves the selection and copies nothing", async () => {
    const app = await openApp("missing");
    await app.press("id:begin-first");
    await app.press("id:range");
    await app.press("id:bar-markdown");
    await app.waitFor("text:4 selected");
    expect(app.texts()).toContain("selecting");
  });
});

describe("the copied HTML", () => {
  test("HTML keeps the structure and escapes markup that is not safe", () => {
    const html = markdownToHtml("# Hi **you**\n\n- [x] done\n- <script>x</script>\n\n| a | b |\n|---|:-:|\n| 1 | 2 |\n\n[bad](javascript:x) [ok](https://example.com)");
    expect(html).toContain("<h1>Hi <strong>you</strong></h1>");
    expect(html).toContain('<li><input type="checkbox" disabled checked> done</li>');
    expect(html).toContain('<td style="text-align:center">2</td>');
    expect(html).toContain('<a href="https://example.com">ok</a>');
    expect(html).not.toContain("<script>");
    expect(html).not.toContain("javascript:");
  });
});
