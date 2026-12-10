import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openChat = () =>
  open("../../App.tsx", { platform: "macos", width: 1280, height: 800, host: { params: { fixtures: "tests/fixtures/transcript-small" } } });

const shown = (app: App, prefix: string) => app.texts().some((text) => text.startsWith(prefix));

test("a finished turn folds its work behind one line and keeps the answer", async () => {
  const app = await openChat();
  await app.waitUntil(() => shown(app, "Worked"), { timeout: 5000 });
  expect(app.texts()).toContain("Коли я переходжу з інбоксу в розмову, у вкладці Network іноді двічі видно GET /conversations, а потім вилазить тост «aborted». Розберись, чому повтор продовжується після того, як список розмонтувався?");
  expect(shown(app, "Готово.")).toBe(true);
  expect(app.texts()).toContain("stream-20000cps · build · 0.9s");
});

test("the last turns open fully: groups, edits with their diffs, reasoning", async () => {
  const app = await openChat();
  await app.waitUntil(() => app.texts().includes("Edit"), { timeout: 5000 });
  expect(app.texts()).toContain("+9");
  expect(app.texts()).toContain("−1");
  expect(app.texts()).toContain("Thinking");
  expect(app.texts().filter((text) => text === "src/api/retry.ts").length).toBeGreaterThan(0);
});

test("a fold closes and opens again", async () => {
  const app = await openChat();
  await app.waitUntil(() => app.texts().includes("Edit"), { timeout: 5000 });
  const fold = app.texts().find((text) => text.startsWith("Worked") && text.includes("file"))!;
  await app.press(`text:${fold}`);
  await app.waitUntil(() => !app.texts().includes("Edit"), { timeout: 2000 });
  await app.press(`text:${fold}`);
  await app.waitUntil(() => app.texts().includes("Edit"), { timeout: 2000 });
});

test("sending replays the recorded turn below the new prompt", async () => {
  const app = await openChat();
  await app.waitUntil(() => shown(app, "Worked"), { timeout: 5000 });
  await app.type("id:composer-input", "Explain the next part in depth.");
  await app.press("id:send");
  await app.waitUntil(() => app.texts().includes("Explain the next part in depth."), { timeout: 5000 });
  await app.waitUntil(() => app.texts().includes("Working"), { timeout: 5000 });
  await app.waitUntil(() => app.texts().includes("perf/agent-20tools-300cps"), { timeout: 10_000 });
});
