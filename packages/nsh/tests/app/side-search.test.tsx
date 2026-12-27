import { describe, expect, open, test, type App } from "nsh/test";

import { probeCount } from "../helpers/open-unit";

const SESSION = "ses_da2e33aa4ffevYX4FFof4Qg4sb";
const PROMPT = "text:Так, виправ у retry.ts.";

const openChats = async () => {
  const app = await open("./side-search-app.tsx", {
    platform: "macos", width: 1200, height: 700, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitFor(PROMPT);
  return app;
};
const find = async (app: App, words: string) => {
  await app.press(PROMPT);
  await app.keyboard.press("mod+f");
  await app.waitFor("id:side-search");
  await app.type("label:Search this conversation", words);
};

describe("search in the side panel's chat", () => {
  test("counts the matches and reads older messages until the found one shows", async () => {
    const app = await openChats();
    expect(app.texts().some((text) => text.includes("renderer"))).toBe(false);
    await find(app, "renderer");
    await app.waitFor("text:3 of 3", { timeout: 5000 });
    await app.waitUntil(() => app.texts().some((text) => text.includes("renderer")), { timeout: 5000 });
    expect(probeCount(app, `older:${SESSION}`)).toBe(1);
    await app.keyboard.press("enter");
    await app.waitFor("text:1 of 3");
    expect(probeCount(app, `older:${SESSION}`)).toBe(1);
  });

  test("says so when nothing is found, and Escape closes the bar", async () => {
    const app = await openChats();
    await find(app, "zzzqqq");
    await app.waitFor("text:No results", { timeout: 5000 });
    expect(probeCount(app, `older:${SESSION}`)).toBe(0);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:side-search"));
  });

  test("letters typed outside a field go to the chat pressed last", async () => {
    const app = await openChats();
    await app.press(PROMPT);
    await app.press("id:type-a");
    expect([probeCount(app, "typed:side"), probeCount(app, "typed:main")]).toEqual([1, 0]);
    await app.press("id:main-body");
    await app.press("id:type-a");
    expect([probeCount(app, "typed:side"), probeCount(app, "typed:main")]).toEqual([1, 1]);
  });

  test("the shortcut searches the chat pressed last, and none after a press elsewhere", async () => {
    const app = await openChats();
    await app.press(PROMPT);
    await app.press("id:main-body");
    await app.keyboard.press("mod+f");
    await app.waitFor("id:main-search");
    expect(app.shows("id:side-search")).toBe(false);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:main-search"));
    await app.press(PROMPT);
    await app.press("id:outside");
    await app.keyboard.press("mod+f");
    await app.wait(100);
    expect(app.shows("id:main-search")).toBe(false);
    expect(app.shows("id:side-search")).toBe(false);
  });
});
