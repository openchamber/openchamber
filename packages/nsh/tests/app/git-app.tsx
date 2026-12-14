import "../../src/host/install";

import { Storage, View, cleanup, host, mount, signal } from "nsh";

import { rememberGitViewSnapshot } from "@/components/views/gitViewSnapshots";
import { useGitStore } from "@/stores/useGitStore";
import { GitScreen } from "../../src/app/git/GitScreen";
import { refreshIntegrationRegistries } from "../../src/app/settings-pages/integration-registries";
import { ShortcutBridge } from "../../src/host/shortcut-bridge";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { bridgeSync } from "../../src/state/sync-bridge";
import { GIT_HEADER_PROVIDERS } from "../../src/ui/git-header.states";
import { GIT_APP_DIRECTORY, GIT_APP_OTHER_DIRECTORY, GIT_APP_REQUESTS_KEY } from "./git-keys";

// A stand-in server behind packages/web's own Git API, so every read and action
// is the runtime API code React calls; the screen sees only what it answers.
const requests: string[] = [];
const nativeFetch = globalThis.fetch;
let workingDiff: "initial" | "expanded" | "restored" | "shifted" = "initial";
let holdWorkingFind = false;
let rejectWorkingFind = false;
const pendingWorkingFind: Array<(reject: boolean) => void> = [];
const directory = signal(GIT_APP_DIRECTORY);
const pendingRemotes = new Map<string, () => void>();

const json = (text: string, status = 200) => new Response(text, { status, headers: { "content-type": "application/json" } });
const fileDiff = (path: string) => {
  const staged = path === "src/staged.ts";
  if (!staged && workingDiff === "shifted") return {
    diff: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1,2 +1,7 @@\n line\n-needle removed\n+needle far away\n+two\n+three\n+extra\n+needle nearby\n+working-result\n`,
    submodule: null,
  };
  const lines = staged || workingDiff === "initial" ? ["needle"]
    : workingDiff === "expanded" ? ["fresh-result", "extra"] : ["restored-result"];
  const added = ["one", "two", "three", ...lines, staged ? "staged-result" : "working-result"];
  return {
    diff: `diff --git a/${path} b/${path}\n--- a/${path}\n+++ b/${path}\n@@ -1 +1,${added.length + 1} @@\n line\n${added.map((line) => `+${line}\n`).join("")}`,
    submodule: null,
  };
};

const status = {
  current: "main",
  tracking: "origin/main",
  ahead: 1,
  behind: 0,
  files: [
    { path: "src/changed.ts", index: " ", working_dir: "M" },
    { path: "src/staged.ts", index: "M", working_dir: " " },
  ],
  isClean: false,
  diffStats: {
    staged: { "src/staged.ts": { insertions: 5, deletions: 0 } },
    working: { "src/changed.ts": { insertions: 5, deletions: 0 } },
  },
};

const branches = {
  all: ["main", "feature/login", "remotes/origin/main"],
  current: "main",
  branches: { main: { ahead: 1, behind: 0 }, "feature/login": { ahead: 0, behind: 0 } },
};

globalThis.fetch = async (input: string | URL | Request, init?: RequestInit) => {
  const url = String(input instanceof Request ? input.url : input);
  if (!url.includes("/api/")) return nativeFetch(input, init);
  const parsed = new URL(url, "http://stand.invalid");
  const method = (init?.method ?? "GET").toUpperCase();
  const body = String(init?.body ?? "");
  const path = parsed.pathname;
  const remoteDirectory = path === "/api/git/remotes" ? parsed.searchParams.get("directory") : null;
  requests.push(`${method} ${path}${parsed.searchParams.has("path") ? `?path=${parsed.searchParams.get("path")}` : ""} ${body}`.trim());
  if (host.params.remotesRace === "true" && remoteDirectory) requests.push(`remotes ${remoteDirectory}`);
  void Storage.setItem(GIT_APP_REQUESTS_KEY, JSON.stringify(requests));
  if (path === "/api/git/projects") {
    // SAFETY: packages/ui's project overview read posts the directories it asks about as JSON.
    const { directories } = JSON.parse(body || "{}") as { directories?: string[] };
    return json(JSON.stringify({ projects: (directories ?? []).map((directory) => ({ directory, isGitRepository: true, root: directory, worktrees: [] })) }));
  }
  if (path === "/api/git/status") return json(JSON.stringify(status));
  if (path === "/api/git/branches" && method === "GET") return json(JSON.stringify(branches));
  if (path === "/api/git/remotes" && method === "GET") {
    const url = remoteDirectory === GIT_APP_OTHER_DIRECTORY
      ? "https://github.com/fixture/other.git"
      : "https://forge.example.invalid/team/tools/app.git";
    const response = json(JSON.stringify([{ name: "origin", fetchUrl: url, pushUrl: url }]));
    if (host.params.remotesRace === "true" && remoteDirectory) {
      return new Promise((resolve) => pendingRemotes.set(remoteDirectory, () => resolve(response)));
    }
    return response;
  }
  if (path === "/api/source-control/providers") return json(JSON.stringify({ providers: GIT_HEADER_PROVIDERS }));
  if (path === "/api/source-control/instances") {
    return json(JSON.stringify({ instances: [{ provider: "gitlab", instance: "https://forge.example.invalid" }] }));
  }
  if (path === "/api/git/stage" || path === "/api/git/unstage") return json(JSON.stringify({ success: true }));
  if (path === "/api/git/commit") return json(JSON.stringify({ success: true, commit: "a".repeat(40), branch: "main", summary: { changes: 1, insertions: 2, deletions: 1 } }));
  if (path === "/api/git/diff") {
    const filePath = parsed.searchParams.get("path") ?? "src/changed.ts";
    if (rejectWorkingFind && filePath === "src/changed.ts") return json('{"error":"refresh failed"}', 500);
    return json(JSON.stringify(fileDiff(filePath)));
  }
  if (path === "/api/git/diffs") {
    // SAFETY: the runtime posts the paths of the files in this search as JSON.
    const { paths } = JSON.parse(body) as { paths: string[] };
    const response = json(JSON.stringify({ diffs: paths.map((file) => ({ path: file, ...fileDiff(file) })) }));
    if (holdWorkingFind && paths.includes("src/changed.ts")) {
      return new Promise<Response>((resolve) => {
        pendingWorkingFind.push((reject) => resolve(reject ? json('{"error":"refresh failed"}', 500) : response));
      });
    }
    return response;
  }
  return json(JSON.stringify({ error: "not in the stand" }), 404);
};

bridgeI18n();
const { git } = bridgeRuntimeAPIs();
bridgeSync({
  directory,
  sessions: () => ({ entries: [] }),
  live: () => ({ loaded: true, items: [] }),
  load: async () => {},
});
rememberGitViewSnapshot(GIT_APP_DIRECTORY, { directory: GIT_APP_DIRECTORY, commitMessage: "Fix the login form", generatedHighlights: [] });

mount(() => {
  refreshIntegrationRegistries(() => 0);
  cleanup(host.on("select-other-repository", () => { directory.set(GIT_APP_OTHER_DIRECTORY); }));
  cleanup(host.on("select-first-repository", () => { directory.set(GIT_APP_DIRECTORY); }));
  cleanup(host.on("settle-remotes", (target) => {
    if (target !== GIT_APP_DIRECTORY && target !== GIT_APP_OTHER_DIRECTORY) return;
    pendingRemotes.get(target)?.();
    pendingRemotes.delete(target);
  }));
  cleanup(host.on("hold-working-find", () => { holdWorkingFind = true; }));
  cleanup(host.on("settle-working-find", (result) => {
    rejectWorkingFind = result === "reject";
    pendingWorkingFind.shift()?.(rejectWorkingFind);
  }));
  cleanup(host.on("replace-working-patch", () => { workingDiff = "restored"; }));
  cleanup(host.on("shift-working-match", () => {
    workingDiff = "shifted";
    status.diffStats.working["src/changed.ts"] = { insertions: 6, deletions: 1 };
    void useGitStore.getState().fetchStatus(GIT_APP_DIRECTORY, git, { force: true });
  }));
  cleanup(host.on("refresh-working-counts", () => {
    workingDiff = "expanded";
    status.diffStats.working["src/changed.ts"].insertions = 6;
    void useGitStore.getState().fetchStatus(GIT_APP_DIRECTORY, git, { force: true });
  }));
  cleanup(host.on("restore-working-counts", () => {
    workingDiff = "restored";
    status.diffStats.working["src/changed.ts"].insertions = 5;
    void useGitStore.getState().fetchStatus(GIT_APP_DIRECTORY, git, { force: true });
  }));
  return (
    <View class="flex-1">
      <ShortcutBridge />
      <GitScreen directory={directory} testID="git-screen" />
    </View>
  );
});
