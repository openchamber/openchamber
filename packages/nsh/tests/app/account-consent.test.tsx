import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { ANSWERS_KEY } from "./account-consent-keys";

const openApp = (params: Record<string, string> = {}) => open("./account-consent-app.tsx", { platform: "linux", width: 1280, height: 800, host: { params } });
const answers = (app: App): string[] => JSON.parse(app.storage()[ANSWERS_KEY] ?? "[]");

describe("another machine asks to sign this computer in to its account", () => {
  test("a waiting request opens the window, and the answer goes to that request before the next one shows", async () => {
    const app = await openApp();
    await app.waitUntil(() => app.count("id:consent-allow") === 1);
    expect(app.texts().some((text) => text.includes("studio") && text.includes("person@example.com"))).toBe(true);
    await app.press("id:consent-allow");
    await app.waitUntil(() => app.texts().some((text) => text.includes("laptop")));
    await app.press("id:consent-decline");
    await app.waitUntil(() => app.count("id:consent-decline") === 0);
    expect(answers(app)).toEqual(['first {"allow":true}', 'second {"allow":false}']);
  });

  test("a failed answer keeps the window open with an error", async () => {
    const app = await openApp({ fail: "true" });
    await app.waitUntil(() => app.count("id:consent-allow") === 1);
    await app.press("id:consent-allow");
    await app.waitFor("text:Your answer did not reach OpenChamber. Try again.");
    expect(app.count("id:consent-allow")).toBe(1);
  });
});
