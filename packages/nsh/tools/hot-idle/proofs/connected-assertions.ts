import { expect, type App } from "nsh/test";

export function waitForConnectedSeeds(app: App) {
  return app.waitUntil(() => app.storage()["contracts-stand-ready"] === "yes", { timeout: 60_000 });
}

export async function assertConnectedTransitions(app: App) {
  await app.waitUntil(() => {
    const state = app.storage();
    return state["contracts-permission-reply"] === "failed" || (
      state["contracts-permission-reply"] === "once;duplicate-blocked"
      && state["contracts-permission-removed"] === "yes"
      && state["contracts-action-exited"] === "yes"
    );
  }, { timeout: 60_000 });
  expect(app.storage()["contracts-permission-reply"]).toBe("once;duplicate-blocked");
}
