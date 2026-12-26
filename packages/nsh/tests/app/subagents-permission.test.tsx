import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";

const card = "id:p-child-permission-per_1";
const field = `${card}-actions-note-field`;
const REASON = "Use a branch";
const start = async () => {
  const app = await open("./subagents-permission-app.tsx", { platform: "macos", width: 900, height: 900 });
  await app.waitUntil(() => app.count(card) === 1);
  return app;
};
const typed = async (app: App) => {
  await app.press(`${card}-actions-add-note`);
  await app.type(field, REASON);
  expect(app.value(field)).toBe(REASON);
};

describe("a subagent's permission request in the Subagents panel", () => {
  test("shows the command and what Always would save", async () => {
    const app = await start();
    expect(app.texts()).toContain(t("chat.permissionCard.alwaysAllowPatterns", { patterns: "git push *" }));
    expect(app.texts().some((text) => text.includes("git push origin main"))).toBe(true);
    expect(app.count(`${card}-actions-deny-shortcut`)).toBe(1);
  });

  test("keeps a typed reason when new data arrives", async () => {
    const app = await start();
    await typed(app);
    await app.press("id:refresh");
    await app.waitUntil(() => app.texts().some((text) => text.includes("$2")));
    expect(app.count(field)).toBe(1);
    expect(app.value(field)).toBe(REASON);
  });

  test("keeps the card and the reason when the reply fails, and leaves once it is delivered", async () => {
    const app = await start();
    await typed(app);
    await app.press(`${card}-actions-deny`);
    await app.waitUntil(() => app.texts().includes(`panel per_1:reject:${REASON}`));
    expect(app.count(card)).toBe(1);
    await app.waitUntil(() => app.count(`${card}-actions-responding`) === 0);
    expect(app.value(field)).toBe(REASON);
    await app.press("id:recover");
    await app.press(`${card}-actions-deny`);
    await app.waitUntil(() => app.count(card) === 0);
    expect(app.texts()).toContain(`panel per_1:reject:${REASON}|per_1:reject:${REASON}`);
  });

  test("the card or dock that appeared last answers the keys, and neither does while a reason is typed", async () => {
    const app = await start();
    await app.keyboard.press("alt+backspace");
    await app.waitUntil(() => app.texts().includes("panel per_1:reject:"));
    await app.press("id:show-dock");
    await app.press("id:show-dock");
    await app.press("id:show-dock");
    await app.keyboard.press("alt+backspace");
    await app.waitUntil(() => app.texts().includes("dock reject:"));
    expect(app.texts()).toContain("panel per_1:reject:");
    await typed(app);
    await app.keyboard.press("alt+backspace");
    expect(app.texts()).toContain("dock reject:");
    expect(app.texts()).toContain("panel per_1:reject:");
  });
});
