import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const state = (app: App) => app.accessibility("id:state")?.name;
const reveals = (app: App) => app.accessibility("id:reveals")?.name;

describe("useRevealOnOpen", () => {
  test("a composing field is revealed once, then the scroll is the user's", async () => {
    const app = await open("./useRevealOnOpen-app.tsx", { platform: "macos" });
    await app.waitUntil(() => state(app) === "closed:0");
    expect(reveals(app)).toBe("none");

    await app.press("id:open");
    await app.waitUntil(() => reveals(app) === "nearest/nearest/false");

    await app.press("id:tick");
    await app.waitUntil(() => state(app) === "open:1");
    await app.press("id:close");
    await app.waitUntil(() => state(app) === "closed:1");
    await app.press("id:tick");
    await app.press("id:open");
    await app.waitUntil(() => state(app) === "open:2");
    expect(reveals(app)).toBe("nearest/nearest/false");
  });
});
