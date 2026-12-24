import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const start = () => open("./ui-block-form-app.tsx", { platform: "macos", width: 700, height: 1200 });
const has = (app: App, part: string) => app.texts().some((text) => text.includes(part));

describe("a block that waits for answers", () => {
  test("a page in tabs leads to the last tab, and Send there takes every tab's fields", async () => {
    const app = await start();
    expect(app.count("id:page-button-Send")).toBe(0);
    await app.type("label:Project", "Atlas");
    await app.press("Next");
    await app.type("label:Folder", "~/atlas");
    await app.press("id:page-button-Send");
    await app.waitUntil(() => has(app, '"project":"Atlas"') && has(app, '"folder":"~/atlas"'));
  });

  test("a picked card folds, and the answers go out with the last pick", async () => {
    const app = await start();
    await app.press("id:cards-button-Drop");
    await app.waitUntil(() => app.texts().includes("1 of 2 chosen"));
    expect(app.texts()).not.toContain("One");
    await app.press("text:Change");
    await app.waitUntil(() => app.texts().includes("One"));
    await app.press("id:cards-button-Drop");
    await app.waitUntil(() => !app.texts().includes("One"));
    await app.press("id:cards-button-Keep");
    await app.waitUntil(() => has(app, '"button":"Drop"') && has(app, '"button":"Keep"'));
  });

  test("a part picked in a chart stays picked while the form below is filled in", async () => {
    const app = await start();
    expect(app.texts()).toContain("Total");
    await app.press("text:Input");
    await app.waitUntil(() => !app.texts().includes("Total"));
    await app.type("label:Name", "Atlas");
    expect(app.value("label:Name")).toBe("Atlas");
    expect(app.texts()).not.toContain("Total");
  });

  test("a slider follows the pointer and stops at its end", async () => {
    const app = await start();
    await app.drag("label:Size", { x: 45 });
    expect(app.texts()).toContain("6");
    expect(app.texts()).not.toContain("5");
    await app.drag("label:Size", { x: 600 });
    expect(app.texts().filter((text) => text === "10")).toHaveLength(3);
  });

  test("a slider whose steps miss its end stops at the last step", async () => {
    const app = await start();
    await app.drag("label:Step", { x: 600 });
    expect(app.texts()).toContain("9");
  });
});
