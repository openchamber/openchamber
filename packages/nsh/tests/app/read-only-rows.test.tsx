import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { PROBE_KEY } from "../../harness/probe";

const BANNER = "id:slot-read-only";
const ROWS = [
  "composer-trust-paused", "read-only-worktree-setup", "read-only-goal", "composer-auto-review",
  "composer-pr-watch", "composer-extension-wait", "composer-background-work", "read-only-queue",
];
const openRows = (rows: string) => open("./read-only-rows-app.tsx", { platform: "macos", width: 1000, height: 900, host: { params: { rows } } });
const allRows = async () => {
  const app = await openRows("1");
  await app.waitFor("id:composer-background-work");
  await app.waitUntil(async () => {
    if (!app.shows("id:composer-trust-paused")) await app.press("id:skip-trust");
    return app.shows("id:composer-trust-paused");
  });
  return app;
};
const probes = (app: App) => (app.storage()[PROBE_KEY] ?? "").split("\n");

describe("rows above the read-only banner", () => {
  test("every row stands inside the banner's frame, above its text, in React's order", async () => {
    const app = await allRows();
    const frame = app.layout(BANNER);
    const tops = ROWS.map((id) => app.layout(`id:${id}`)?.y ?? Number.NaN);
    const text = app.layout(`${BANNER}-message`)?.y ?? Number.NaN;
    expect(tops.every((top, index) => top > (index === 0 ? (frame?.y ?? Number.NaN) - 1 : tops[index - 1]))).toBe(true);
    expect(text > tops[tops.length - 1]).toBe(true);
    expect(app.texts()).toContain("Fix the flaky test");
    expect(app.texts()).toContain("sleep 600");
  });

  test("a chat with nothing to show has only the banner", async () => {
    const app = await openRows("0");
    await app.waitFor(BANNER);
    const shown = ROWS.filter((id) => app.shows(`id:${id}`));
    expect(shown).toEqual([]);
  });

  test("the paused folder leaves its row when the banner names the folder, and the setup row when it ends", async () => {
    const app = await allRows();
    await app.press("id:outside");
    await app.waitUntil(() => !app.shows("id:composer-trust-paused"));
    await app.press("id:setup-ends");
    await app.waitUntil(() => !app.shows("id:read-only-worktree-setup"));
    expect(app.shows("id:read-only-goal")).toBe(true);
  });

  test("a queued message can be removed but not edited or sent, alone and in a list", async () => {
    const app = await allRows();
    expect([app.count("id:read-only-queue-row-q1-edit"), app.count("id:read-only-queue-row-q1-send")]).toEqual([0, 0]);
    await app.press("id:read-only-queue-row-q1-remove");
    expect(probes(app)).toContain("remove:q1");
    await app.press("id:queue-more");
    await app.waitFor("id:read-only-queue-header");
    if (!app.shows("id:read-only-queue-row-q2")) await app.press("id:read-only-queue-header");
    await app.waitFor("id:read-only-queue-row-q2-remove");
    expect([app.count("id:read-only-queue-row-q2-edit"), app.count("id:read-only-queue-row-q2-send")]).toEqual([0, 0]);
  });
});
