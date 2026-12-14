import { describe, expect, open, test } from "nsh/test";
import type { App } from "nsh/test";

import { workingEntryKey } from "@/components/views/git/workingEntry";

import { t } from "../../src/lib/i18n";
import { GIT_APP_DIRECTORY, GIT_APP_OTHER_DIRECTORY, GIT_APP_REQUESTS_KEY } from "./git-keys";

const openScreen = (width = 480) => open("./git-app.tsx", { platform: "macos", width, height: 900 });

const requests = (app: App): string[] => JSON.parse(app.storage()[GIT_APP_REQUESTS_KEY] ?? "[]");
const sent = (app: App, prefix: string) => requests(app).filter((line) => line.startsWith(prefix));
const workingFindReads = (app: App) => sent(app, "POST /api/git/diffs")
  .filter((request) => request.includes('"paths":["src/changed.ts"],"staged":false'));
const changesShown = (app: App) => app.waitFor(`label:${t("gitView.changes.stageFileAria", { path: "src/changed.ts" })}`);
const openFind = async (app: App) => {
  await app.keyboard.press("mod+f");
  await app.waitFor("id:git-screen-find-input");
};

describe("GitScreen on the runtime's Git API", () => {
  test("status, branches, changes and the repository link reach the panel from the server's answers", async () => {
    const app = await openScreen();
    await app.waitFor(`label:${t("gitView.changes.stageFileAria", { path: "src/changed.ts" })}`);
    await app.waitFor(`label:${t("gitView.changes.unstageFileAria", { path: "src/staged.ts" })}`);
    expect(app.texts()).toContain("main");
    expect(sent(app, "GET /api/git/status").length).toBeGreaterThan(0);
    expect(sent(app, "GET /api/git/branches").length).toBeGreaterThan(0);
    expect(sent(app, "GET /api/git/remotes").length).toBeGreaterThan(0);
    const views = `label:${t("gitView.header.repositoryViews")}`;
    await app.waitFor(views);
    await app.press(views);
    await app.waitFor(`text:${t("gitView.header.openRepository", { provider: "GitLab" })}`);
  });

  test("Repository views ignores late remotes and hides the previous repository link while loading", async () => {
    const app = await open("./git-app.tsx", { platform: "macos", width: 480, height: 900, host: { params: { remotesRace: "true" } } });
    const views = `label:${t("gitView.header.repositoryViews")}`;
    const link = (provider: string) => `text:${t("gitView.header.openRepository", { provider })}`;
    const waitForRead = (target: string, count: number) =>
      app.waitUntil(() => requests(app).filter((request) => request === `remotes ${target}`).length === count);
    await waitForRead(GIT_APP_DIRECTORY, 1);
    await app.host.send("select-other-repository", null);
    await waitForRead(GIT_APP_OTHER_DIRECTORY, 1);
    await app.host.send("settle-remotes", GIT_APP_OTHER_DIRECTORY);
    await app.waitFor(views);
    await app.press(views);
    await app.waitFor(link("GitHub"));
    await app.host.send("settle-remotes", GIT_APP_DIRECTORY);
    await app.wait(0);
    expect(app.shows(link("GitHub"))).toBe(true);
    expect(app.shows(link("GitLab"))).toBe(false);

    await app.keyboard.press("escape");
    await app.host.send("select-first-repository", null);
    await waitForRead(GIT_APP_DIRECTORY, 2);
    await app.waitFor(views);
    await app.press(views);
    await app.waitFor(`text:${t("gitView.stashes.title")}`);
    expect(app.shows(link("GitHub"))).toBe(false);
  });

  test("staging a file posts its path and reads the status again", async () => {
    const app = await openScreen();
    const stage = `label:${t("gitView.changes.stageFileAria", { path: "src/changed.ts" })}`;
    await app.waitFor(stage);
    const readsBefore = sent(app, "GET /api/git/status").length;
    await app.press(stage);
    await app.waitUntil(() => sent(app, "POST /api/git/stage").length === 1);
    expect(sent(app, "POST /api/git/stage")[0]).toContain('"paths":["src/changed.ts"]');
    await app.waitUntil(() => sent(app, "GET /api/git/status").length > readsBefore);
  });

  test("Commit sends the drafted message with the staged files only", async () => {
    const app = await openScreen();
    const commit = `label:${t("gitView.commit.commitAria")}`;
    await app.waitFor(commit);
    await app.press(commit);
    await app.waitUntil(() => sent(app, "POST /api/git/commit").length === 1);
    const request = sent(app, "POST /api/git/commit")[0] ?? "";
    expect(request).toContain('"message":"Fix the login form"');
    expect(request).toContain('"files":["src/staged.ts"]');
  });

  test("a wide panel reads the shown file's diff through the runtime's diff route and draws its lines", async () => {
    const app = await openScreen(1280);
    await app.waitUntil(() => sent(app, "GET /api/git/diff?path=").length > 0);
    await app.waitUntil(() => ["line", "one", "two", "three"].every((line) => app.texts().includes(line)));
  });

  test("Find opens collapsed rows in both Git sections and reads their patches only when opened", async () => {
    const app = await openScreen();
    await changesShown(app);
    expect(app.shows(`label:${t("diffFind.placeholder")}`)).toBe(false);
    expect(sent(app, "POST /api/git/diffs")).toEqual([]);
    expect(app.shows("text:staged-result")).toBe(false);
    expect(app.shows("text:working-result")).toBe(false);
    await openFind(app);
    await app.type("id:git-screen-find-input", "needle");
    await app.waitFor("text:1/2");
    await app.waitUntil(() => app.shows("text:staged-result") || app.shows("text:working-result"));
    const other = app.shows("text:staged-result") ? "working-result" : "staged-result";
    await app.press("id:git-screen-find-next");
    await app.waitFor("text:2/2");
    await app.waitFor(`text:${other}`);
    const reads = sent(app, "POST /api/git/diffs");
    expect(reads.some((request) => request.includes('"paths":["src/staged.ts"],"staged":true'))).toBe(true);
    expect(reads.some((request) => request.includes('"paths":["src/changed.ts"],"staged":false'))).toBe(true);
  });

  test("the Find shortcut highlights the current match in the wide Git diff and Escape clears it", async () => {
    const app = await openScreen(1280);
    await app.waitFor("text:needle");
    const fill = () => app.spanStyle("id:git-screen-working-wide-entry >> text:/^needle$/").backgroundColor;
    const before = fill();
    await app.keyboard.press("mod+f");
    await app.waitFor("id:git-screen-find-input");
    await app.type("id:git-screen-find-input", "needle");
    await app.waitFor("text:1/2");
    await app.waitUntil(() => app.shows("text:needle") && fill() !== before);
    await app.keyboard.press("escape");
    await app.waitUntil(() => !app.shows("id:git-screen-find-input") && fill() === before);
  });

  test("a working diff count change replaces its cached search matches", async () => {
    const app = await openScreen();
    await changesShown(app);
    await openFind(app);
    await app.type("id:git-screen-find-input", "needle");
    await app.waitFor("text:1/2");
    await app.waitUntil(() => app.shows("text:staged-result") || app.shows("text:working-result"));
    if (!app.shows("text:working-result")) await app.press("id:git-screen-find-next");
    await app.waitFor("text:working-result");
    await app.host.send("refresh-working-counts", null);
    await app.waitFor("text:1/1");
    await app.waitFor("text:fresh-result");
    const reads = sent(app, "POST /api/git/diffs");
    expect(workingFindReads(app)).toHaveLength(2);
    expect(reads.filter((request) => request.includes('"paths":["src/staged.ts"],"staged":true'))).toHaveLength(1);
  });

  test("Next skips old working hits while a refresh is pending and after it fails", async () => {
    const app = await openScreen();
    await changesShown(app);
    await openFind(app);
    await app.type("id:git-screen-find-input", "needle");
    await app.waitFor("text:1/2");
    await app.waitFor("text:staged-result");
    await app.host.send("hold-working-find", null);
    await app.host.send("refresh-working-counts", null);
    await app.waitUntil(() => workingFindReads(app).length === 2);
    await app.waitFor("text:1/1+");
    await app.press("id:git-screen-find-next");
    expect(app.shows("text:working-result")).toBe(false);
    await app.host.send("settle-working-find", "reject");
    await app.waitFor("id:git-screen-find-warning");
    await app.waitFor("text:1/1");
    await app.press("id:git-screen-find-next");
    expect(app.shows("text:working-result")).toBe(false);
  });

  test("a late working patch cannot add hits to a newer revision", async () => {
    const app = await openScreen();
    await changesShown(app);
    await app.host.send("hold-working-find", null);
    await openFind(app);
    await app.type("id:git-screen-find-input", "needle");
    await app.waitUntil(() => workingFindReads(app).length === 1);
    await app.waitFor("text:1/1+");
    await app.host.send("refresh-working-counts", null);
    await app.waitFor("text:+6");
    await app.host.send("settle-working-find", "resolve");
    await app.waitUntil(() => workingFindReads(app).length === 2);
    await app.waitFor("text:1/1+");
    await app.press("id:git-screen-find-next");
    expect(app.shows("text:working-result")).toBe(false);
    await app.host.send("settle-working-find", "resolve");
    await app.waitFor("text:1/1");
  });

  test("working Find reads a new patch when line counts return to their initial values", async () => {
    const app = await openScreen();
    await changesShown(app);
    await openFind(app);
    await app.type("id:git-screen-find-input", "one");
    await app.waitFor("text:1/2");
    await app.press("id:git-screen-find-next");
    await app.waitFor("text:working-result");
    await app.host.send("refresh-working-counts", null);
    await app.waitFor("text:fresh-result");
    await app.waitUntil(() => workingFindReads(app).length === 2);
    await app.waitFor("text:2/2");
    await app.host.send("restore-working-counts", null);
    await app.waitFor("text:restored-result");
    await app.waitUntil(() => workingFindReads(app).length === 3);
    await app.waitFor("text:2/2");
    await app.press("id:git-screen-find-input");
    await app.keyboard.press("mod+a");
    await app.type("id:git-screen-find-input", "needle");
    await app.waitFor("text:1/1");
  });

  test("a shifted addition stays selected at the nearest added match", async () => {
    const app = await openScreen();
    await changesShown(app);
    await openFind(app);
    await app.type("id:git-screen-find-input", "needle");
    await app.waitFor("text:1/2");
    await app.press("id:git-screen-find-next");
    await app.waitFor("text:2/2");
    await app.host.send("shift-working-match", null);
    await app.waitFor("text:4/4");
  });

  test("reopening Find reads a fresh patch even when the old read is still pending", async () => {
    const app = await openScreen();
    await changesShown(app);
    await app.host.send("hold-working-find", null);
    await openFind(app);
    await app.type("id:git-screen-find-input", "needle");
    await app.waitUntil(() => workingFindReads(app).length === 1);
    await app.press("id:git-screen-find-close");
    await app.host.send("replace-working-patch", null);
    await openFind(app);
    await app.waitUntil(() => workingFindReads(app).length === 2);
    await app.host.send("settle-working-find", "resolve");
    await app.waitUntil(() => app.texts().includes("1/1+"));
    await app.host.send("settle-working-find", "resolve");
    await app.waitUntil(() => app.texts().includes("1/1"));
    expect(app.shows("text:working-result")).toBe(false);
  });

  test("widening the Git panel keeps the last result even when its staged diff was already open", async () => {
    const app = await openScreen();
    const staged = workingEntryKey({ repository: GIT_APP_DIRECTORY, section: "staged", path: "src/staged.ts" });
    const stagedHeader = "id:git-file-header-staged-src/staged.ts";
    await app.waitFor(stagedHeader);
    await app.press(stagedHeader);
    await app.waitFor("text:staged-result");
    await app.press("id:git-file-header-unstaged-src/changed.ts");
    await app.waitFor("text:working-result");
    const stagedFill = () => app.spanStyle(`id:git-screen-working-${staged} >> text:/^staged-result$/`).backgroundColor;
    const before = stagedFill();
    await openFind(app);
    await app.type("id:git-screen-find-input", "staged-result");
    await app.waitFor("text:1/1");
    await app.waitUntil(() => stagedFill() !== before);
    await app.setViewport(1280, 900);
    await app.waitFor("id:git-screen-working-wide-entry >> text:staged-result");
  });
});
