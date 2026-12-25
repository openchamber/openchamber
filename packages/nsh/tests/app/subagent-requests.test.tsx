import { expect, open, test } from "nsh/test";

import { t } from "../../src/lib/i18n";

test("a chat shows what its subagents wait for once their sessions are known, and nobody else's requests", async () => {
  const app = await open("./subagent-requests-app.tsx", { platform: "macos", width: 900, height: 800 });
  expect(app.count("id:dock")).toBe(0);
  await app.press("id:arrive");
  await app.waitUntil(() => app.count("id:dock") === 1);
  expect(app.texts()).toContain("Pick a target");
  expect(app.texts()).toContain(t("chat.formCard.fromSubagent"));
  expect(app.texts()).not.toContain("Not for this chat");
  await app.waitUntil(() => app.texts().includes("Permissions: per_1"));
});

test("another chat of the same folder shows its own request without asking the server again", async () => {
  const app = await open("./subagent-requests-app.tsx", { platform: "macos", width: 900, height: 800 });
  await app.press("id:arrive");
  await app.waitUntil(() => app.texts().includes("Pick a target"));
  const read = app.texts().find((text) => text.startsWith("Forms read:"));
  await app.press("id:switch");
  await app.waitUntil(() => app.texts().includes("Not for this chat"));
  expect(app.texts()).not.toContain("Pick a target");
  expect(app.texts().find((text) => text.startsWith("Forms read:"))).toBe(read);
});
