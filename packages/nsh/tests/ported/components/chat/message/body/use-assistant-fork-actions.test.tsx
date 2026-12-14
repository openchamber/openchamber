import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { FORK_ACTIONS_KEY } from "./use-assistant-fork-actions-keys";

const logOf = (app: App): string[] => JSON.parse(app.storage()[FORK_ACTIONS_KEY] ?? "[]");
const stateOf = (app: App, id: string) => app.accessibility(`id:${id}-state`)?.name;

async function start() {
  const app = await open("./use-assistant-fork-actions-app.tsx", { platform: "macos" });
  await app.waitUntil(() => stateOf(app, "plan") === "closed|idle|none");
  return app;
}

describe("useAssistantForkActions", () => {
  test("a fork press stops the row press and opens the dialog only for a plan with text", async () => {
    const app = await start();
    await app.press("id:plan-click");
    await app.waitUntil(() => stateOf(app, "plan") === "open|idle|none");
    expect(logOf(app)).toEqual(["plan:stop", "plan:prevent"]);
    await app.press("id:blank-click");
    expect(stateOf(app, "blank")).toBe("closed|idle|none");
  });

  test("confirming starts the session from the source directory and closes the dialog", async () => {
    const app = await start();
    await app.press("id:plan-click");
    await app.press("id:plan-confirm");
    await app.waitUntil(() => stateOf(app, "plan") === "closed|idle|none");
    expect(logOf(app)).toContain("create:ses_plain:/repo/plain:Plan text:build");
  });

  test("an effective directory wins and onSaved replaces closing the dialog", async () => {
    const app = await start();
    await app.press("id:saved-click");
    await app.press("id:saved-confirm");
    await app.waitUntil(() => logOf(app).includes("saved:saved"));
    expect(logOf(app)).toContain("create:ses_plain:/repo/effective:Saved plan:build");
    expect(stateOf(app, "saved")).toBe("open|idle|none");
  });

  test("a missing source directory or session reports the failure and starts nothing", async () => {
    const app = await start();
    await app.press("id:orphan-confirm");
    await app.waitFor("text:Source session directory is unavailable");
    await app.press("id:none-confirm");
    await app.waitFor("text:Source session is unavailable");
    expect(logOf(app).filter((entry) => entry.startsWith("create:"))).toEqual([]);
    expect(stateOf(app, "orphan")).toBe("closed|idle|none");
  });

  test("a worktree that needs a Git repository says so and keeps the dialog open", async () => {
    const app = await start();
    await app.press("id:plan-click");
    await app.press("id:plan-confirm-worktree");
    await app.waitUntil(() => stateOf(app, "plan") === "open|idle|none");
    expect(app.texts().some((text) => /Git/.test(text))).toBe(true);
  });

  test("fork from here, the parallel composer and Ask other models pass their arguments once", async () => {
    const app = await start();
    await app.press("id:plan-from-here");
    await app.press("id:none-from-here");
    await app.press("id:plan-multirun");
    await app.press("id:blank-multirun");
    await app.press("id:plan-ask");
    await app.press("id:orphan-ask");
    await app.waitUntil(() => stateOf(app, "plan") === "closed|idle|ses_plain");
    const log = logOf(app);
    expect(log.filter((entry) => entry.startsWith("fork-after:"))).toEqual(["fork-after:ses_plain:plan-message"]);
    expect(log.filter((entry) => entry.includes(":parallel:"))).toHaveLength(1);
    expect(log.find((entry) => entry.startsWith("plan:parallel:"))?.endsWith("\n\nPlan text")).toBe(true);
    expect(stateOf(app, "orphan")).toBe("closed|idle|none");
  });
});
