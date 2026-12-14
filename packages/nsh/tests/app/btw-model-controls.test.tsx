import { describe, expect, open, test } from "nsh/test";

const openApp = () => open("./btw-model-controls-app.tsx", { platform: "macos", width: 1280, height: 800 });

describe("the btw composer's model controls", () => {
  test("an agent picked there is the fork's, and the shown session's config stays as it was", async () => {
    const app = await openApp();
    await app.press("id:btw-agent-trigger");
    await app.waitFor("id:btw-agent-review");
    await app.press("id:btw-agent-review");

    await app.waitUntil(() => app.texts().includes("fork review -"));
    expect(app.texts()).toContain("config build gpt-5.5");
  });

  test("as React's, an effort picked before the fork has a model of its own changes neither the btw selection nor the shown session", async () => {
    const app = await openApp();
    expect(app.texts()).toContain("effort high");
    await app.press("id:btw-variant-trigger");
    await app.waitFor("label:Low");
    await app.press("label:Low");

    await app.wait(300);
    expect(app.texts()).toContain("effort high");
    expect(app.texts()).toContain("fork - -");
    expect(app.texts()).toContain("config build gpt-5.5");
  });

  test("once the fork has its own agent and model, an effort picked there shows at once", async () => {
    const app = await openApp();
    await app.press("id:pin-model");
    await app.press("id:btw-variant-trigger");
    await app.waitFor("label:Low");
    await app.press("label:Low");
    await app.waitUntil(() => app.texts().includes("effort low"));
  });
});
