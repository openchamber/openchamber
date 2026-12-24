import { expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

const openChat = async (height: number, fixture = "transcript-subagents", last = "It found nothing.") => {
  const app = await open("../../App.tsx", { platform: "macos", width: 1280, height, host: { params: { fixtures: `tests/fixtures/${fixture}` } } });
  await app.waitUntil(() => app.texts().includes(last), { timeout: 5000 });
  if (!app.texts().includes("Find the cause")) await app.press("text:Worked · >> nth=0");
  await app.waitUntil(() => app.texts().includes("Find the cause"));
  return app;
};
const opened = async (app: App, row: string) => {
  const before = new Set(app.texts());
  await app.press(`text:${row}`);
  await app.waitUntil(() => app.texts().some((text) => !before.has(text)), { timeout: 3000 });
  return app.texts().filter((text) => !before.has(text));
};

test("a background subagent's row shows its report, its error, or that it was stopped", async () => {
  const app = await openChat(2400);
  expect(await opened(app, "Find the cause")).toEqual(["Prompt of Find the cause", "The cause is a stale cache."]);
  expect(await opened(app, "Run the tests")).toEqual(["Prompt of Run the tests", "Error:", "The model is overloaded."]);
  const texts = app.texts();
  expect(texts[texts.indexOf("Read the logs") - 1]).toBe("stopped");
});

test("a subagent the user stopped while the agent waited shows the stop, not an error", async () => {
  const app = await openChat(2400);
  const texts = app.texts();
  expect(texts[texts.indexOf("Halt here") - 1]).toBe("stopped");
  const shown = await opened(app, "Halt here");
  expect(shown).toEqual(["Prompt of Halt here", "Stopped by you. The agent was told this was your stop, not a failure."]);
  expect(app.texts()).not.toContain("Subagent cancelled");
});

test("reports drawn from the saved copy, without time or text, claim neither a duration nor an empty result", async () => {
  const app = await openChat(2400, "transcript-subagents-saved");
  const texts = app.texts();
  const work = texts.slice(texts.indexOf("Agent Task"), texts.indexOf("Read the logs") + 1);
  expect(work).toEqual(["Agent Task", "Find the cause", "Agent Task", "Run the tests", "Agent Task", "stopped", "Read the logs"]);
  for (const name of ["Find the cause", "Run the tests", "Read the logs"]) expect(await opened(app, name)).toEqual([`Prompt of ${name}`]);
});

test("a report that woke the session after its answer is drawn as Subagent finished", async () => {
  const app = await openChat(2400);
  const finished = app.texts().filter((text) => text.startsWith("Subagent finished:"));
  expect(finished).toHaveLength(1);
  expect(finished[0]).toContain("Look deeper");
});

test("an answered question shows its answers, and a call without output says so", async () => {
  const app = await openChat(2400);
  expect(await opened(app, "Questions asked: 1")).toEqual(["Which branch?", "dev"]);
  await opened(app, "Ran 1 command");
  await app.waitUntil(() => app.texts().includes("Custom report"), { timeout: 3000 });
  expect(await opened(app, "Custom report")).toContain("No output produced");
});

test("a failed write shows what it was given in a box of limited height, above its error", async () => {
  const app = await openChat(900);
  await opened(app, "Ran 1 command");
  expect(app.texts()).toContain("+80");
  await app.press("text:Write File");
  await app.waitUntil(() => app.texts().includes("Permission denied"), { timeout: 3000 });
  const row = app.layout("text:Write File");
  const error = app.layout("text:Permission denied");
  if (!row || !error) throw new Error("the failed write is not laid out");
  expect(error.y - row.y).toBeGreaterThan(300);
  expect(error.y - row.y).toBeLessThan(600);
  const shown = app.texts().join("\n");
  expect(shown).not.toContain("--- /dev/null");
  expect(shown).not.toContain("@@ -0,0");
});
