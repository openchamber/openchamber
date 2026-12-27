import { expect, open, test } from "nsh/test";

const flame = "id:status-primary-warming";

test("the Context row follows the warming state: the flame, the time left, each chat's own state and both presses", async () => {
  const app = await open("./work-status-warming-app.tsx", { width: 600, height: 700, platform: "macos" });
  await app.waitFor("id:status-primary-context");
  expect(app.count(flame)).toBe(0);

  await app.press("id:enable");
  await app.waitFor(flame);
  expect(app.accessibility(flame)?.pressed).toBe("true");
  await app.hover(flame);
  await app.waitUntil(() => app.texts().some((text) => /\b(10:00|9:5\d)\b/.test(text)));

  await app.press(flame);
  await app.waitUntil(() => app.accessibility(flame)?.pressed === "false");
  expect(app.texts()).toContain("asked: warm /p false");
  await app.press(flame);
  await app.waitUntil(() => app.accessibility(flame)?.pressed === "true");
  expect(app.texts()).toContain("asked: warm /p false, warm /p true");

  await app.press("id:open-cold");
  await app.waitUntil(() => app.accessibility(flame)?.pressed === "false");
  await app.press("id:open-child");
  await app.waitUntil(() => app.count(flame) === 0);
  await app.press("id:open-warm");
  await app.waitFor(flame);
  await app.press("id:disable");
  await app.waitUntil(() => app.count(flame) === 0);
});
