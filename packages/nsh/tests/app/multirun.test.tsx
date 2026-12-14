import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { t } from "../../src/lib/i18n";
import { RUN_FRAME, RUN_KEY, RUN_PROMPT } from "../../src/ui/run-overview.states";
import { MULTIRUN_CALLS_KEY } from "./multirun-keys";

const openScreen = (params: Record<string, string> = {}) => open("./multirun-app.tsx", {
  platform: "macos", width: RUN_FRAME.width, height: RUN_FRAME.height, host: { params },
});
const calls = (app: App): string[] => (app.storage()[MULTIRUN_CALLS_KEY] ?? "").split("\n").filter(Boolean);
const called = (app: App, line: string) => calls(app).filter((call) => call === line).length;

describe("MultirunScreen on the stores RunOverview reads", () => {
  test("the open run reaches the overview: title, lanes, worktrees, progress and the variant's first prompt", async () => {
    const app = await openScreen();
    await app.waitUntil(() => app.texts().join("\n").includes(RUN_PROMPT));
    const texts = app.texts().join("\n");
    expect(texts).toContain("Lock the cache before the read");
    expect(texts).toContain(t("multirun.overview.meta.runsPlural", { count: 3 }));
    expect(texts).toContain(t("multirun.overview.meta.worktrees"));
    expect(texts).toContain(t("multirun.overview.meta.progress", { done: 2, total: 3 }));
    expect(called(app, "prompt:lane-a")).toBe(1);
  });

  test("a lane waiting on a permission shows in the bar", async () => {
    const app = await openScreen({ waiting: "true" });
    await app.waitFor("id:multirun-bar-status");
    expect(app.texts()).toContain(t("multirun.overview.bar.waiting", { count: 1 }));
  });

  test("fuse starts the run's fusion from the finished lanes with the current model as judge", async () => {
    const app = await openScreen();
    await app.press("id:multirun-fuse");
    await app.press("id:multirun-fuse-start");
    await app.waitUntil(() => called(app, `fuse:${RUN_KEY}:lane-a,lane-b:anthropic/claude-sonnet`) === 1);
  });

  test("renaming the title renames the run", async () => {
    const app = await openScreen();
    await app.press("id:multirun-title");
    await app.waitFor("id:multirun-rename");
    await app.type("id:multirun-rename", " now");
    await app.submit("id:multirun-rename");
    await app.waitUntil(() => called(app, `rename:${RUN_KEY}:Lock the cache before the read now`) === 1);
  });

  test("archive archives the run", async () => {
    const app = await openScreen();
    await app.press("id:multirun-archive");
    await app.waitUntil(() => called(app, `archive:${RUN_KEY}`) === 1);
  });

  test("without stand-ins the screen reads packages/ui's own modules: a run the sync does not know shows the missing state", async () => {
    const app = await openScreen({ modules: "none" });
    await app.waitFor("id:multirun-missing");
    expect(app.texts()).toContain(t("multirun.overview.missing"));
    expect(app.count("id:multirun-fuse")).toBe(0);
  });
});
