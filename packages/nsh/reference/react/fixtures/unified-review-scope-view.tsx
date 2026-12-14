import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { TooltipProvider } from "@/components/ui/tooltip";
import { UnifiedReviewScopeView } from "@/components/views/git/UnifiedReviewScopeView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18nStore } from "@/lib/i18n";
import { buildDiffFileFingerprint, reviewedFilesScopeKey } from "@/lib/reviewedFiles";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { SourceControlAuthStatus } from "@/lib/source-control/types";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useGitStore } from "@/stores/useGitStore";
import { useReviewedFilesStore } from "@/stores/useReviewedFilesStore";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider } from "@/sync/sync-context";
import { getEffectiveShortcutCombo, ShortcutDispatcher, shortcutRegistry } from "@/lib/shortcuts";

import { createWebAPIs } from "../../../../web/src/api/index";
import {
  commit, comparisonFiles, context, directory, endpoint, filePatch, modified, original, paths, pull, reviewScopeError, reviewScopeState, status,
} from "../../../src/ui/unified-review-scope-view.states";
import type { ReviewScopeState } from "../../../src/ui/unified-review-scope-view.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const noop = () => undefined;
const sdk = OpenCode.make({ baseUrl: location.origin, fetch: async () => new Response(null, { status: 503 }) });
const repository = { repositoryId: context.repositoryId, configRevision: "config", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] };
const binding = {
  status: "bound", repository: { supported: true, ...repository }, revision: 4,
  binding: {
    repositoryId: context.repositoryId, configRevision: "config", revision: 4, state: "bound",
    providers: [{ provider: "github", instance: "github.com", accountId: context.accountId, primaryRemote: "origin", readiness: "ready", endpoint }],
    remotes: [], auxiliary: [],
  },
};
const user = { provider: "github", instance: "github.com", id: "7", username: "octocat" };
const connected: SourceControlAuthStatus = {
  provider: "github", instance: "github.com", status: "connected", connected: true, user,
  accounts: [{
    id: context.accountId, credentialId: context.accountId, credentialRevision: 1, providerUserId: context.accountId,
    providerUserStatus: "available", user, current: true, source: "oauth", status: "valid",
  }],
};

function installResponses(state: ReviewScopeState) {
  const previous = window.fetch;
  const responseFiles = state.result === "files" ? comparisonFiles : [];
  const prListed = state.scope === "pr";
  const loading = () => new Promise<Response>(() => undefined);
  let attempt = 0;
  const comparison = (response: () => Response): Response | Promise<Response> => {
    if (state.result === "loading") return loading();
    if (state.result === "error" && attempt++ === 0) return Response.json({ error: reviewScopeError }, { status: 503 });
    return response();
  };
  window.fetch = (async (input, init) => {
    const url = new URL(input instanceof Request ? input.url : String(input), location.href);
    const path = url.searchParams.get("path") ?? paths[0];
    switch (url.pathname) {
      case "/api/git/check": return Response.json(true);
      case "/api/git/status": return Response.json(status);
      case "/api/git/projects": return Response.json({ projects: [{ directory, isGitRepository: true, status }] });
      case "/api/git/branches":
        if (state.result === "resolving-base") return loading();
        return Response.json({ all: state.result === "missing-base" ? [status.current] : ["main", status.current], current: status.current, branches: {}, defaultBranches: state.result === "missing-base" ? {} : { origin: "main" } });
      case "/api/git/branch-base":
        if (state.result === "resolving-base") return loading();
        return Response.json({ base: state.result === "missing-base" ? null : "refs/heads/main" });
      case "/api/git/log": return Response.json({ all: [commit], latest: commit, total: 1 });
      case "/api/git/commit-files": return comparison(() => Response.json({ files: responseFiles.map((file) => ({ ...file, changeType: "M", isBinary: false })) }));
      case "/api/git/range-files": return comparison(() => Response.json({ files: responseFiles }));
      case "/api/git/commit-diff":
      case "/api/git/range-diff": return Response.json({ diff: filePatch(path) });
      case "/api/source-control/binding": return Response.json(binding);
      case "/api/source-control/github/pr/status": return Response.json({
        identity: { provider: "github", instance: "github.com" }, project: pull.project, branch: status.current, changeRequest: null,
      });
      case "/api/source-control/github/pulls/list": return Response.json({ items: prListed ? [pull] : [], page: 1, hasMore: false });
      case "/api/walkthrough/pr-diff":
        return comparison(() => new Response(responseFiles.map(({ path: file }) => filePatch(file)).join(""), { headers: { "content-type": "text/plain" } }));
      case "/api/walkthrough/pr-file": return Response.json({ original, modified });
      default:
        if (url.pathname.endsWith("/diff") && url.pathname.includes("/session")) {
          return comparison(() => Response.json(responseFiles.map((file) => ({
            file: file.path, patch: filePatch(file.path), status: "modified", additions: 1, deletions: 1,
          }))));
        }
        if (url.pathname.startsWith("/api/")) return Response.json({ error: "No fixture response" }, { status: 503 });
        return previous.call(window, input, init);
    }
  }) satisfies typeof window.fetch;
  return () => { window.fetch = previous; };
}

function tag(root: HTMLElement) {
  root.querySelector("[data-find-surface]")?.setAttribute("data-testid", "review-scope");
  root.querySelector("[data-git-header-repository]")?.parentElement?.setAttribute("data-testid", "review-scope-header");
  root.querySelector('[data-stacked-diff-path]')?.closest("[data-diff-virtual-root]")?.setAttribute("data-testid", "review-scope-accordion");
  for (const button of root.querySelectorAll("button")) {
    const label = button.getAttribute("aria-label");
    const text = button.textContent;
    if (text?.includes(pull.title)) button.setAttribute("data-testid", "review-scope-pulls-pr-team/project#17");
    if (text?.includes(commit.message)) button.setAttribute("data-testid", "pick-commit");
    if (text?.trim() === "Retry") button.setAttribute("data-testid", "review-scope-retry");
    if (label === "Walkthrough") button.setAttribute("data-testid", "review-scope-walkthrough");
  }
}

export function UnifiedReviewScopeViewFixture() {
  const state = reviewScopeState(new URLSearchParams(location.search).get("state") ?? location.hash.slice(1));
  const [ready, setReady] = useState(false);
  const [apis] = useState(createWebAPIs);
  useEffect(() => {
    const stop = installResponses(state);
    const github = githubLikeDescriptor();
    if (state.result === "unavailable") github.features = { ...github.features, changeRequestPatch: false };
    useSourceControlProviderRegistry.setState({ ordered: [github], byId: new Map([[github.id, github]]), status: "ready", holdsList: true });
    useSourceControlAuthStore.setState({ entries: { [getSourceControlAuthKey(context)]: { status: connected, isLoading: false, hasChecked: true } } });
    useGitStore.getState().setActiveDirectory(directory);
    useGitStore.getState().restoreStatus(directory, status);
    if (state.reviewed && status.current) {
      const key = reviewedFilesScopeKey(useGitStore.getState().runtimeKey, directory, { kind: "branch", baseRef: "refs/heads/main", headRef: status.current });
      for (const path of paths) {
        useReviewedFilesStore.getState().markReviewed(key, path, buildDiffFileFingerprint({ path, index: "", working_dir: "M", insertions: 0, deletions: 0 }));
      }
    }
    useSessionUIStore.setState({ currentSessionId: state.session ? "review-session" : null });
    const dispatcher = new ShortcutDispatcher({ registry: shortcutRegistry, getBinding: (id) => getEffectiveShortcutCombo(id) });
    const dispatch = (event: KeyboardEvent) => { if (dispatcher.dispatch(event)) event.preventDefault(); };
    window.addEventListener("keydown", dispatch);
    void (state.locale ? useI18nStore.getState().setLocale(state.locale) : Promise.resolve()).then(() => setReady(true));
    return () => {
      window.removeEventListener("keydown", dispatch);
      stop();
    };
  }, [state]);
  return (
    <LogoProviders>
      <SyncProvider sdk={sdk} directory={directory}>
        <RuntimeAPIContext.Provider value={apis}>
          <TooltipProvider>
            <PortalsInFixture />
            <Tagger apply={tag} />
            <div data-testid="fixture" dir={state.rtl ? "rtl" : "ltr"} className="flex flex-col bg-background text-foreground" style={{ width: state.width ?? 640, height: 580, containerType: "inline-size" }}>
              {ready ? (
                <UnifiedReviewScopeView
                  visible isWide={state.wide ?? false} rootDirectory={directory} effectiveDirectory={directory}
                  repositoryName={state.rtl ? "المستودع" : "project"} repositoryOptions={state.nested ? [directory, `${directory}/nested`] : undefined}
                  onSelectRepository={noop} activeDiffScope={state.scope} unreviewedOnly={state.reviewed}
                  onScopeChange={noop} totalWorkingFileCount={0} onCopyCommitHash={noop} onCommitConflict={noop}
                  onCommitActionSuccess={noop} rootIsGitRepo nestedRepos={undefined} onStartReview={noop} reviewSubmitting={state.reviewSubmitting}
                />
              ) : null}
            </div>
          </TooltipProvider>
        </RuntimeAPIContext.Provider>
      </SyncProvider>
    </LogoProviders>
  );
}
