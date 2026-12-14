import * as React from "react";

import { DiffView } from "@/components/views/DiffView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { registerRuntimeAPIs } from "@/contexts/runtimeAPIRegistry";
import { ThemeSystemProvider } from "@/contexts/ThemeSystemContext";
import type { GitStatus } from "@/lib/api/types";
import { I18nProvider } from "@/lib/i18n";
import { useI18nStore } from "@/lib/i18n/store";
import { opencodeClient } from "@/lib/opencode/client";
import { buildDiffFileFingerprint, reviewedFilesScopeKey } from "@/lib/reviewedFiles";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { ChangeRequest, SourceControlReadContext, SourceControlUser } from "@/lib/source-control/types";
import { useDirectoryStore } from "@/stores/useDirectoryStore";
import { useGitStore } from "@/stores/useGitStore";
import { usePullRequestSelectionStore } from "@/stores/usePullRequestSelectionStore";
import { useReviewedFilesStore } from "@/stores/useReviewedFilesStore";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { SyncProvider } from "@/sync/sync-context";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { createWebAPIs } from "../../../../web/src/api/index";

import { DIFF_DIRECTORY, DIFF_ERROR, diffFixtureFiles, diffViewCase, diffViewStates } from "../../../src/ui/diff-view.states";
import { Tagger } from "./tag";

type Case = ReturnType<typeof diffViewCase>;

const endpoint = { displayUrl: "https://github.com/team/project", fingerprint: "fetch" };
const REPOSITORY = { repositoryId: "repo-1", configRevision: "config", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] };
const PROVIDER = { provider: "github", instance: "github.com" } as const;
const CONTEXT: SourceControlReadContext = {
  ...PROVIDER, accountId: "github.com#7", repositoryId: "repo-1", bindingRevision: 4, directory: DIFF_DIRECTORY, primaryRemote: "origin",
};
const USER: SourceControlUser = { ...PROVIDER, id: "7", username: "octocat" };
const REQUEST: ChangeRequest = {
  ...PROVIDER, id: "team/project#17", number: 17, title: "PR 17",
  project: { ...PROVIDER, id: "team/project", owner: "team", name: "project", url: endpoint.displayUrl },
  url: `${endpoint.displayUrl}/pull/17`, state: "open", draft: false, base: "main", head: "feature",
};

function initialize(state: Case) {
  const status: GitStatus = {
    current: "feature", tracking: null, ahead: 0, behind: 0, isClean: state.noFiles ?? false,
    files: state.noFiles ? [] : diffFixtureFiles,
  };
  const loadingStatus = state.content === "loading-repository";
  const branches = state.content === "resolving-base" ? null : {
    all: state.content === "no-base" ? ["feature"] : ["main", "feature"],
    current: "feature",
    branches: {},
    defaultBranches: state.content === "no-base" ? {} : { origin: "main" },
  };
  useGitStore.setState({
    directories: new Map([[DIFF_DIRECTORY, {
      isGitRepo: state.content !== "not-git",
      repoUnreadable: state.content === "git-unreadable" ? DIFF_ERROR : null,
      status: loadingStatus ? null : status,
      branches,
      linesOwed: false,
      log: null,
      identity: null,
      diffCache: new Map(),
      indexRevision: 0,
      lastRepoCheckAt: Date.now(),
      lastStatusFetch: Date.now(),
      lastStatusChange: Date.now(),
      lastLogFetch: 0,
      lastBranchesFetch: branches ? Date.now() : 0,
      lastIdentityFetch: 0,
      logMaxCount: 0,
      askedRemoteOnlyBranches: [],
      isLoadingStatus: loadingStatus,
      isLoadingBranches: branches === null,
      isLoadingLog: false,
      isLoadingIdentity: false,
    }]]),
  });
  useDirectoryStore.setState({ currentDirectory: state.directory === null ? null : DIFF_DIRECTORY });
  if (state.reviewed) {
    const marks = useReviewedFilesStore.getState();
    for (const file of diffFixtureFiles) {
      const key = reviewedFilesScopeKey(getRuntimeKey(), DIFF_DIRECTORY, { kind: "working-tree", scope: file.index === "M" ? "staged" : "working" });
      if (key) marks.markReviewed(key, file.path, buildDiffFileFingerprint(file));
    }
  }
  useSessionUIStore.setState({ currentSessionId: state.scope === "turn" ? "fixture-turn" : null });
  useUIStore.setState({ diffFileListMode: state.tree ? "tree" : "flat", isMobile: state.narrow ?? false });
  if (state.narrow) {
    Object.defineProperty(navigator, "maxTouchPoints", { configurable: true, value: 1 });
    Object.defineProperty(window, "innerWidth", { configurable: true, value: 350 });
  }
  if (state.rtl) useI18nStore.getState().setLocale("ar");
  const descriptor = githubLikeDescriptor();
  const github = { ...descriptor, features: { ...descriptor.features, changeRequestPatch: state.content !== "pr-unavailable" } };
  useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]), status: "ready", holdsList: true });
  useSourceControlAuthStore.setState({
    entries: { [getSourceControlAuthKey(CONTEXT)]: {
      status: {
        ...PROVIDER, status: "connected", connected: true, user: USER,
        accounts: [{
          id: CONTEXT.accountId, credentialId: CONTEXT.accountId, credentialRevision: 1, providerUserId: "github.com#7",
          providerUserStatus: "available", user: USER, current: true, source: "oauth", status: "valid",
        }],
      },
      isLoading: false,
      hasChecked: true,
    } },
  });
  if (state.scope === "pr" && (state.content === "pr-unavailable" || state.content === "loading-diff" || !state.content)) {
    usePullRequestSelectionStore.getState().requestDiff(DIFF_DIRECTORY, { kind: "pr", number: REQUEST.number, sourceRepo: { owner: REQUEST.project.owner, repo: REQUEST.project.name } });
  }
  const previousFetch = globalThis.fetch;
  const blocked = () => new Promise<Response>(() => {});
  const failure = () => Response.json({ error: DIFF_ERROR }, { status: 503 });
  const commit = {
    hash: "abcdef1234567", date: "2026-11-16T12:00:00Z", message: "Fix login",
    author_name: "Fixture", author_email: "fixture@example.test", filesChanged: 0, insertions: 0, deletions: 0, parents: [],
  };
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    const { pathname, origin } = new URL(input instanceof Request ? input.url : String(input), location.href);
    if (pathname === "/api/source-control/binding") {
      if (state.content === "resolving-base") return blocked();
      if (state.content === "no-base") return failure();
      return Response.json({
        repository: REPOSITORY,
        revision: 4,
        binding: {
          repositoryId: "repo-1", configRevision: "config", revision: 4, state: "bound",
          providers: [{ ...PROVIDER, accountId: CONTEXT.accountId, primaryRemote: "origin", readiness: "ready", endpoint }],
          remotes: [], auxiliary: [],
        },
      });
    }
    if (pathname === "/api/source-control/github/pulls/list") {
      if (state.content === "pr-loading") return blocked();
      if (state.content === "pr-error") return failure();
      return Response.json({ items: [REQUEST], page: 1, hasMore: false });
    }
    if (pathname.startsWith("/api/walkthrough/")) return state.content === "loading-diff" ? blocked() : Response.json({ files: [] });
    if (pathname === "/api/git/status") return loadingStatus ? blocked() : Response.json(status);
    if (pathname === "/api/git/projects") return Response.json({ projects: [{
      directory: DIFF_DIRECTORY, isGitRepository: state.content !== "not-git", status,
    }] });
    if (pathname === "/api/git/branches") return branches ? Response.json(branches) : blocked();
    if (pathname === "/api/git/log") return Response.json(state.content === "commit-empty"
      ? { all: [], latest: null, total: 0 } : { all: [commit], latest: commit, total: 1 });
    if (pathname === "/api/git/commit-files") return state.content === "comparison-error" ? failure()
      : state.content === "loading-diff" ? blocked() : Response.json({ files: [] });
    if (pathname === "/api/git/range-files") return state.content === "branch-error" ? failure()
      : state.content === "loading-branch-files" ? blocked() : Response.json({ files: [] });
    if (pathname.endsWith("/diff")) {
      if (state.scope === "turn") return state.content === "turn-error" ? failure()
        : state.content === "loading-turn" ? blocked() : Response.json([]);
      return Response.json({ diff: "--- a/src/main.ts\n+++ b/src/main.ts\n@@ -1 +1 @@\n-old line\n+new line\n" });
    }
    if (pathname.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "Content-Type": "text/event-stream" } });
    if (!pathname.startsWith("/api/") && origin === location.origin) return previousFetch(input, init);
    return Response.json({ error: "Unavailable in fixture" }, { status: 503 });
  }, previousFetch);
  const apis = createWebAPIs();
  registerRuntimeAPIs(apis);
  return { apis, dispose: () => { registerRuntimeAPIs(null); globalThis.fetch = previousFetch; } };
}

function Fixture({ state }: { state: Case }) {
  const [env] = React.useState(() => initialize(state));
  const tag = React.useCallback((root: HTMLElement) => {
    const panel = root.querySelector("[data-find-surface]");
    panel?.setAttribute("data-testid", state.id);
    panel?.querySelector("button[aria-label='Unreviewed files only']")?.setAttribute("data-testid", `${state.id}-unreviewed`);
    const expand = panel?.querySelector(".diff-toolbar__expand-button");
    expand?.setAttribute("data-testid", `${state.id}-expand-all`);
    const sidebar = panel?.querySelector("section.w-72");
    sidebar?.setAttribute("data-testid", `${state.id}-sidebar`);
    const retry = [...panel?.querySelectorAll("button") ?? []].find((button) => button.textContent?.trim() === "Retry");
    retry?.setAttribute("data-testid", `${state.id}-retry`);
    const body = panel?.lastElementChild;
    if (!body?.querySelector("[data-diff-virtual-content]")) body?.setAttribute("data-testid", `${state.id}-state`);
  }, [state]);
  React.useEffect(() => env.dispose, [env]);
  return (
    <I18nProvider>
      <ThemeSystemProvider>
        <RuntimeAPIContext.Provider value={env.apis}>
          <SyncProvider sdk={opencodeClient.getSdkClient()} directory={DIFF_DIRECTORY}>
            <div dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.narrow ? 350 : 1060, height: 520 }}>
              <DiffView directory={state.foreign ? DIFF_DIRECTORY : null} diffScope={state.scope ?? "all"} stackedDefaultCollapsedAll />
            </div>
            <Tagger apply={tag} />
          </SyncProvider>
        </RuntimeAPIContext.Provider>
      </ThemeSystemProvider>
    </I18nProvider>
  );
}

export function DiffViewFixture() {
  return <Fixture state={diffViewCase(new URLSearchParams(location.search).get("case") ?? "")} />;
}

export const diffViewVariants = diffViewStates.slice(1).map((state) => (
  [`diff-view-${state.id}`, () => <Fixture state={state} />] as const
));
