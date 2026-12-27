import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";
import { t } from "../../src/lib/i18n";

const INPUT = "id:composer-input";
const openRows = async (params: Record<string, string> = {}) => {
  const app = await open("./composer-rows-app.tsx", { platform: "macos", width: 1280, height: 900, host: { params } });
  await app.waitFor("id:composer-form-footer");
  return app;
};
const calls = (app: App, prefix: string) => (app.storage()[PROBE_KEY] ?? "").split("\n").filter((call) => call.startsWith(prefix));
const top = (app: App, id: string) => app.layout(`id:${id}`)?.y ?? Number.NaN;

describe("rows above the composer", () => {
  test("commands of the chat and its subagents show, open, and leave one by one", async () => {
    const app = await openRows({ shells: "1" });
    await app.waitFor("id:composer-background-work-toggle");
    await app.press("id:another-chat");
    await app.press("id:composer-background-work-toggle");
    await app.waitFor("id:composer-background-work-shell-two-subagent");
    expect(app.shows("id:composer-background-work-shell-other")).toBe(false);
    await app.press("id:composer-background-work-stop-all");
    await app.waitUntil(() => calls(app, "stop:").length === 2);
    expect(calls(app, "stop:")).toEqual(["stop:ses_1:one", "stop:ses_child:two"]);
    await app.press("id:one-exits");
    await app.waitUntil(() => !app.shows("id:composer-background-work-shell-one"));
    expect(app.shows("id:composer-background-work-shell-two")).toBe(true);
  });

  test("a running command stays above the done hint, and the hint above the suggested prompt", async () => {
    const app = await openRows({ shells: "1" });
    await app.waitFor("id:composer-background-work-toggle");
    await app.waitFor("id:composer-suggestion");
    expect(top(app, "composer-background-work") < top(app, "composer-done-hint")).toBe(true);
    expect(top(app, "composer-done-hint") < top(app, "composer-suggestion")).toBe(true);
  });

  test("the hints leave while a turn runs", async () => {
    const app = await openRows();
    await app.waitFor("id:composer-done-hint");
    await app.press("id:turn-starts");
    await app.waitUntil(() => !app.shows("id:composer-done-hint") && !app.shows("id:composer-suggestion"));
    await app.press("id:turn-ends");
    await app.waitFor("id:composer-done-hint");
  });

  test("the suggested prompt goes into the composer and leaves the row", async () => {
    const app = await openRows();
    await app.waitFor("id:composer-suggestion");
    await app.press("id:composer-suggestion-apply");
    await app.waitUntil(() => app.value(INPUT) === "Add a test");
    await app.waitUntil(() => !app.shows("id:composer-suggestion"));
  });

  test("AI Review opens the review dialog of this chat", async () => {
    const app = await openRows({ review: "1" });
    await app.waitFor("id:composer-review-hint");
    await app.press("id:composer-review-hint-ai-review");
    await app.waitFor("id:composer-review");
  });

  test("a goal says it waits for subagents only while one of this chat's own runs", async () => {
    const app = await openRows({ goal: "1" });
    await app.waitFor("id:composer-goal-status-active");
    expect(app.texts()).toContain(t("chat.goal.status.evaluating"));
    await app.press("id:subagent-starts");
    await app.waitUntil(() => app.texts().includes(t("chat.goal.status.waitingForSubagents")));
    expect(app.texts().includes(t("chat.goal.status.evaluating"))).toBe(false);
    await app.press("id:other-subagent");
    await app.waitUntil(() => app.texts().includes(t("chat.goal.status.evaluating")));
  });

  test("the worktree's setup shows above the goal and hides the creating row until it ends", async () => {
    const app = await openRows({ goal: "1" });
    await app.waitFor("id:composer-goal");
    await app.press("id:creation-starts");
    await app.waitFor("id:composer-creating-session");
    await app.press("id:setup-starts");
    await app.waitFor("id:composer-worktree-setup");
    expect(app.texts()).toContain(t("chat.worktreeSetup.running"));
    expect(app.shows("id:composer-creating-session")).toBe(false);
    expect(top(app, "composer-worktree-setup") < top(app, "composer-goal")).toBe(true);
    await app.press("id:setup-ends");
    await app.waitFor("id:composer-creating-session");
    expect(app.shows("id:composer-worktree-setup")).toBe(false);
  });
});
