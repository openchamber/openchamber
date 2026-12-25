import { expect, open, test } from "nsh/test";

test("an accepted permission mode stays shown until the listed session changes", async () => {
  const app = await open("./permission-mode-write-app.tsx", { platform: "macos", width: 600, height: 400 });
  expect(app.texts()).toContain("mode ask");

  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("writes 1"));
  await app.wait(50);
  expect(app.texts()).toContain("mode auto");

  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("writes 2"));
  await app.wait(50);
  expect(app.texts()).toContain("mode ask");

  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("writes 3"));
  await app.wait(50);
  expect(app.texts()).toContain("mode auto");

  await app.press("id:announce-ask");
  await app.waitUntil(() => app.texts().includes("mode ask"));
});

test("a press keeps its mode when the press before it is announced meanwhile", async () => {
  const app = await open("./permission-mode-write-app.tsx", { platform: "macos", width: 600, height: 400 });
  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("writes 1"));
  await app.press("id:hold");
  await app.press("id:cycle");
  await app.press("id:announce-auto");
  expect(app.texts()).toContain("mode ask");
  await app.press("id:release");
  await app.waitUntil(() => app.texts().includes("writes 2"));
  await app.wait(50);
  expect(app.texts()).toContain("mode ask");
});

test("a subagent's chat, which the session list does not hold, keeps the mode picked in it", async () => {
  const app = await open("./permission-mode-write-app.tsx", { platform: "macos", width: 600, height: 400 });
  await app.press("id:child");
  expect(app.texts()).toContain("mode ask");
  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("writes 1"));
  await app.wait(50);
  expect(app.texts()).toContain("mode auto");
});

test("an earlier press answered last does not bring its mode back", async () => {
  const app = await open("./permission-mode-write-app.tsx", { platform: "macos", width: 600, height: 400 });
  await app.press("id:hold");
  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("stored auto"));
  await app.press("id:answer-next");
  await app.press("id:cycle");
  await app.waitUntil(() => app.texts().includes("writes 1"));
  await app.press("id:announce-both");
  await app.press("id:release");
  await app.waitUntil(() => app.texts().includes("writes 2"));
  await app.wait(50);
  expect(app.texts()).toContain("mode ask");
});
