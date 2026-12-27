import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

const calls = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter(Boolean);
const says = (app: App, held: boolean) => app.waitUntil(() => app.texts().includes(`held ${held}`));
const card = (id: string) => `id:btw-permission-${id}`;
const start = () => open("./side-requests-app.tsx", {
  platform: "macos", width: 1280, height: 900, host: { params: { fixtures: "tests/fixtures/transcript-small" } },
});

describe("a side chat that waits for an answer", () => {
  test("holds its turn for a permission and for a form whose call still runs, not for one whose call ended", async () => {
    const app = await start();
    await says(app, false);
    await app.press("id:permissions");
    await says(app, true);
    await app.press("id:nothing");
    await says(app, false);
    await app.press("id:heldForm");
    await says(app, true);
    await app.press("id:releasedForm");
    await app.waitFor("id:btw-form-frm_released");
    await says(app, false);
  });

  test("stops holding the turn when the panel closes", async () => {
    const app = await start();
    await app.press("id:permissions");
    await says(app, true);
    await app.press("id:toggle");
    await says(app, false);
  });

  test("shows the shortcuts, which answer its newest card and then the one before", async () => {
    const app = await start();
    await app.press("id:permissions");
    await app.waitFor(card("per_2"));
    expect(app.count(`${card("per_2")}-actions-once-shortcut`)).toBe(1);
    expect(app.count(`${card("per_2")}-actions-deny-shortcut`)).toBe(1);
    await app.keyboard.press("alt+backspace");
    await app.waitUntil(() => calls(app).includes("reply:true:per_2:reject"));
    await app.waitUntil(() => app.count(card("per_2")) === 0);
    await app.keyboard.press("alt+enter");
    await app.waitUntil(() => calls(app).includes("reply:true:per_1:once"));
    expect(calls(app).filter((call) => call.startsWith("main:"))).toEqual([]);
  });

  test("gives the shortcuts back to the main chat's dock when the panel closes", async () => {
    const app = await start();
    await app.press("id:permissions");
    await app.waitFor(card("per_2"));
    await app.press("id:toggle");
    await app.waitFor("id:dock");
    await app.keyboard.press("alt+backspace");
    await app.waitUntil(() => calls(app).includes("main:reject"));
    expect(calls(app).filter((call) => call.startsWith("reply:"))).toEqual([]);
  });
});
