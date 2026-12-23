import { expect, open, test } from "nsh/test";

const RUNNING = "id:tool-stop-task_running";
const openChat = async (params: Record<string, string> = {}) => {
  const app = await open("./subagent-stop-app.tsx", {
    platform: "macos", width: 1280, height: 900, host: { params: { fixtures: "tests/fixtures/transcript-running-subagents", ...params } },
  });
  await app.waitUntil(() => app.texts().includes("Both are at work."), { timeout: 10_000 });
  if (!app.texts().includes("Keep going")) await app.press("text:Worked · >> nth=0");
  await app.waitUntil(() => app.texts().includes("Keep going"));
  return app;
};

test("the chat marks only its own subagents running, and only they get Stop", async () => {
  const app = await openChat();
  await app.waitFor(RUNNING);
  expect(app.accessibility(RUNNING)?.name).toBe("Stop subagent");
  expect(app.count("id:tool-stop-task_left")).toBe(0);
  expect(app.texts().filter((text) => text === "in background")).toHaveLength(1);
  expect(app.count("text:ses_elsewhere")).toBe(0);
  expect(app.texts()).toContain("ses_running");
});

test("without an answer about active sessions no subagent reads as running", async () => {
  const app = await openChat({ active: "unknown" });
  expect(app.texts()).not.toContain("in background");
  expect(app.count(RUNNING)).toBe(0);
});

test("Stop is sent once, stays away while the row redraws, and returns with a toast when it fails", async () => {
  const app = await openChat();
  await app.waitFor(RUNNING);
  await app.press(RUNNING);
  await app.waitFor(RUNNING, { state: "gone" });
  await app.press("text:Keep going");
  await app.waitUntil(() => !app.texts().includes("Prompt of Keep going"));
  await app.press("text:Keep going");
  await app.waitUntil(() => app.texts().includes("Prompt of Keep going"));
  expect(app.count(RUNNING)).toBe(0);
  expect(app.texts()).toContain("ses_parent ses_running Keep going");

  await app.press("id:fail");
  await app.waitFor(RUNNING);
  await app.waitUntil(() => app.texts().includes("Couldn't stop the subagent"));
  await app.press(RUNNING);
  await app.waitUntil(() => app.texts().includes("ses_parent ses_running Keep going, ses_parent ses_running Keep going"));
});
