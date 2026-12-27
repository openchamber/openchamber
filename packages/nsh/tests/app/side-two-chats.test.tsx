import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

const REVIEW_PROMPT = "Turn 100: explain the next part.";
const FORK_PROMPT = "Коли я переходжу з інбоксу в розмову";

const calls = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);
const shows = (app: App, prompt: string) => app.texts().some((text) => text.includes(prompt));
const both = async () => {
  const app = await open("./side-two-chats-app.tsx", {
    platform: "macos", width: 1400, height: 900, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
  });
  await app.waitUntil(() => shows(app, REVIEW_PROMPT));
  await app.press("id:toggle-btw");
  await app.waitUntil(() => shows(app, FORK_PROMPT));
  return app;
};

describe("the side panel's chat beside an open /btw", () => {
  test("both show their own messages, whichever opened last", async () => {
    const app = await both();
    expect(shows(app, REVIEW_PROMPT)).toBe(true);
    await app.press("id:toggle-panel");
    await app.waitUntil(() => !shows(app, REVIEW_PROMPT));
    expect(shows(app, FORK_PROMPT)).toBe(true);
    await app.press("id:toggle-panel");
    await app.waitUntil(() => shows(app, REVIEW_PROMPT));
    expect(shows(app, FORK_PROMPT)).toBe(true);
  });

  test("closing /btw lets go of the fork alone", async () => {
    const app = await both();
    await app.press("id:toggle-btw");
    await app.waitUntil(() => calls(app).includes("close:btw"));
    expect(shows(app, REVIEW_PROMPT)).toBe(true);
    await app.wait(100);
    expect(calls(app).filter((call) => call.startsWith("close:"))).toEqual(["close:btw"]);
    expect(new Set(calls(app).filter((call) => call.startsWith("follow:")))).toEqual(new Set(["follow:panel:ses_review", "follow:btw:ses_fork"]));
  });

  test("a permission in the fork holds and answers there, not in the side panel", async () => {
    const app = await both();
    await app.press("id:ask");
    await app.waitFor("id:btw-permission-per_fork");
    await app.waitUntil(() => app.texts().includes("fork held true"));
    expect(app.texts().filter((text) => text === "Permission required").length).toBe(1);
    await app.keyboard.press("alt+enter");
    await app.waitUntil(() => calls(app).includes("reply:ses_fork:per_fork:once"));
    await app.waitUntil(() => app.texts().includes("fork held false"));
    expect(shows(app, REVIEW_PROMPT)).toBe(true);
  });
});
