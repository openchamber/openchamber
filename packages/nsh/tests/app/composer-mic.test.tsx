import { describe, expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

const MIC = `label:${t("chat.dictation.start")}`;

const openComposer = (params: Record<string, string>) =>
  open("./composer-mic-app.tsx", { platform: "macos", width: 1280, height: 800, host: { params } });

describe("the composer mic", () => {
  test("shows next to Send when the Dictation setting is on, as React's", async () => {
    const app = await openComposer({ case: "host" });
    await app.waitFor("id:composer-form-footer");
    await app.waitFor(MIC);
    expect(app.count(MIC)).toBe(1);
  });

  test("is absent when the Dictation setting is off", async () => {
    const app = await openComposer({ case: "host", dictation: "off" });
    await app.waitFor("id:composer-form-footer");
    expect(app.count(MIC)).toBe(0);
  });

  test("follows the setting while the composer is open", async () => {
    const app = await openComposer({ case: "host" });
    await app.waitFor(MIC);
    await app.press("id:dictation-off");
    await app.waitUntil(() => app.count(MIC) === 0);
    await app.press("id:dictation-on");
    await app.waitUntil(() => app.count(MIC) === 1);
  });

  test("is absent in the BTW composer even with the setting on", async () => {
    const app = await openComposer({ case: "btw" });
    await app.waitFor("id:btw-footer");
    expect(app.count(MIC)).toBe(0);
  });

  test("is absent where the platform has no microphone capture, so nothing looks like it records", async () => {
    const app = await openComposer({ case: "host", capture: "off" });
    await app.waitFor("id:composer-form-footer");
    await app.wait(300);
    expect(app.count(MIC)).toBe(0);
  });
});
