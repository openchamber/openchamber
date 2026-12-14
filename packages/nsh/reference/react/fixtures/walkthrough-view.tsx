import { useLayoutEffect, useRef, useState } from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { changed, createRepositoriesServer, remoteRoutes, status } from "@/components/views/git/repositoriesServer.fixture";
import { WalkthroughView } from "@/components/views/walkthrough/WalkthroughView";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import { getRuntimeKey } from "@/lib/runtime-switch";
import { githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import type { GitStatus } from "@/lib/api/types";
import type { SourceControlAuthStatus, SourceControlUser } from "@/lib/source-control/types";
import { useGitStore } from "@/stores/useGitStore";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useWalkthroughStore } from "@/stores/useWalkthroughStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { WALKTHROUGH_ALL, WALKTHROUGH_API, WALKTHROUGH_CONTEXT, WALKTHROUGH_PR, WALKTHROUGH_ROOT, WALKTHROUGH_VIEW_ID, WALKTHROUGH_WEB, walkthroughResult, walkthroughViewStates } from "../../../src/ui/walkthrough-view.states";
import type { WalkthroughFixtureState } from "../../../src/ui/walkthrough-view.states";
import { LogoProviders } from "./openchamber-logo";

const ID = WALKTHROUGH_VIEW_ID;
const sdk = OpenCode.make({ baseUrl: "http://walkthrough.example.test", fetch: () => new Promise<Response>(() => {}) });
const api = createWebAPIs();
const endpoint = { displayUrl: "https://github.com/team/project", fingerprint: "fetch" };
const user: SourceControlUser = { provider: "github", instance: "github.com", id: "7", username: "octocat" };
const connected: SourceControlAuthStatus = {
  provider: "github", instance: "github.com", status: "connected", connected: true, user,
  accounts: [{ id: WALKTHROUGH_CONTEXT.accountId, credentialId: WALKTHROUGH_CONTEXT.accountId, credentialRevision: 1, providerUserId: "github.com#7", providerUserStatus: "available", user, current: true, source: "oauth", status: "valid" }],
};

function Scene({ state }: { state: WalkthroughFixtureState }) {
  const { t } = useI18n();
  const [ready, setReady] = useState(false);
  const frame = useRef<HTMLDivElement | null>(null);

  useLayoutEffect(() => {
    const previous = window.fetch;
    const oldWalkthrough = useWalkthroughStore.getState();
    const oldGit = useGitStore.getState();
    const oldRegistry = useSourceControlProviderRegistry.getState();
    const oldAuth = useSourceControlAuthStore.getState();
    const branch = state.source === "branch" ? "feature" : "main";
    const statuses = new Map<string, GitStatus>([
      [WALKTHROUGH_ROOT, status(branch, [changed("src/status.ts")])],
      [WALKTHROUGH_API, status("feature/api-routes", [changed("src/status.ts")])],
      [WALKTHROUGH_WEB, status("feature/web-theme", [changed("src/label.ts")])],
    ]);
    if (state.missingRepo) statuses.clear();
    const fallback = remoteRoutes("walkthrough");
    const response = walkthroughResult();
    const server = createRepositoriesServer(WALKTHROUGH_ROOT, state.activeNested ? [WALKTHROUGH_API, WALKTHROUGH_WEB] : [], state.discovering ? false : true, statuses, state.discovering ? ["/api/fs/git-dirs"] : [], (request) => {
      const { url } = request;
      if (state.unreadable && url.pathname === "/api/git/status/batch") {
        return new Response(JSON.stringify({ directory: WALKTHROUGH_ROOT, error: "Permission denied", code: "GIT_REPOSITORY_UNREADABLE" }), { headers: { "content-type": "application/x-ndjson" } });
      }
      if (state.unreadable && url.pathname === "/api/git/status") {
        return Response.json({ error: "Permission denied", code: "GIT_REPOSITORY_UNREADABLE" }, { status: 422 });
      }
      if (url.pathname === "/api/source-control/binding" && state.source === "pr") {
        return Response.json({ repository: { repositoryId: "repo-1", configRevision: "config", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] }, revision: 4,
          binding: { repositoryId: "repo-1", configRevision: "config", revision: 4, state: "bound", providers: [{ provider: "github", instance: "github.com", accountId: "github.com#7", primaryRemote: "origin", readiness: "ready", endpoint }], remotes: [], auxiliary: [] } });
      }
      if (url.pathname === "/api/git/branches" && state.source === "branch") return Response.json({ all: ["feature"], current: "feature", branches: { feature: { commit: "abc1234" } } });
      if (url.pathname === "/api/git/log" && state.source === "commit" && state.error) return Response.json({ error: "Could not read commits" }, { status: 500 });
      if (url.pathname === "/api/source-control/github/pulls/list") return state.error
        ? Response.json({ error: "Could not read pull requests" }, { status: 500 }) : Response.json({ items: [], page: 1, hasMore: false });
      if (url.pathname === "/api/walkthrough") {
        if (state.error) return Response.json({ error: "Could not read review" }, { status: 500 });
        if (state.blocked) return Response.json({ ...response, walkthrough: null, readiness: { ready: false, reason: state.blocked, requiredChars: 48000, availableChars: 2400 } });
        if (state.stages) return Response.json({ ...response, walkthrough: null, generating: true });
        return Response.json(state.rendered ? response : { ...response, walkthrough: null });
      }
      if (url.pathname === "/api/walkthrough/stage") return Response.json({ stage: "collecting" });
      return fallback(request);
    });
    const github = githubLikeDescriptor();
    const descriptor = { ...github, features: { ...github.features, changeRequestPatch: !state.prUnavailable } };
    useSourceControlProviderRegistry.setState({ ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: "ready", holdsList: true });
    useSourceControlAuthStore.setState({ entries: { [getSourceControlAuthKey(WALKTHROUGH_CONTEXT)]: { status: connected, isLoading: false, hasChecked: true } } });
    if (state.prUnavailable) useWalkthroughStore.getState().requestTarget(WALKTHROUGH_ROOT, { source: WALKTHROUGH_PR, context: WALKTHROUGH_CONTEXT });
    else useWalkthroughStore.getState().clearRequestedTarget(WALKTHROUGH_ROOT);
    if (state.activeNested) useGitStore.getState().selectNestedRepo(WALKTHROUGH_ROOT, WALKTHROUGH_API);
    const delayed = new Set<string>();
    if (state.pending) delayed.add(state.source === "commit" ? "/api/git/log" : state.source === "pr" ? "/api/source-control/github/pulls/list" : state.source === "branch" ? "/api/git/branches" : "/api/walkthrough");
    window.fetch = async (request, init) => {
      const path = new URL(request instanceof Request ? request.url : request, location.href).pathname;
      if (delayed.has(path)) return new Promise<Response>(() => {});
      if (path.startsWith("/api/git/") || path.startsWith("/api/walkthrough") || path.startsWith("/api/source-control/") || path === "/api/fs/git-dirs") return server.respond(request, init);
      return previous(request, init);
    };
    setReady(true);
    return () => {
      window.fetch = previous;
      useGitStore.setState(oldGit);
      useWalkthroughStore.setState(oldWalkthrough);
      useSourceControlProviderRegistry.setState(oldRegistry);
      useSourceControlAuthStore.setState(oldAuth);
    };
  }, [state]);

  useLayoutEffect(() => {
    const node = frame.current;
    if (!node || !ready) return;
    const tag = () => {
      const content = node.firstElementChild;
      if (!content) return;
      content.setAttribute("data-testid", ID);
      content.querySelector("header")?.setAttribute("data-testid", `${ID}-header`);
      const names = new Map([
        [t("walkthrough.scope.selectorAria"), "source"],
        [t("walkthrough.help.guide"), "guide"],
        [t("walkthrough.options.moreAria"), "more"],
        [t("walkthrough.action.previous"), "previous"],
        [t("walkthrough.action.next"), "next"],
        [t("diffView.reviewed.unreviewedOnly"), "unreviewed"],
      ]);
      for (const button of content.querySelectorAll("button")) {
        const suffix = names.get(button.getAttribute("aria-label") ?? "");
        if (suffix) button.setAttribute("data-testid", `${ID}-${suffix}`);
      }
      content.querySelector('[role="separator"]')?.setAttribute("data-testid", `${ID}-resize`);
      const scopes = new Map([
        [t("walkthrough.scope.all"), "all"], [t("walkthrough.scope.staged"), "staged"], [t("walkthrough.scope.working"), "working"],
        [t("walkthrough.scope.branch"), "branch"], [t("commitComparison.mode"), "commit"], [t("session.githubIntegration.tabs.pullRequests"), "pr"],
      ]);
      for (const row of document.querySelectorAll('[role="menuitemradio"]')) {
        const scope = scopes.get(row.textContent?.trim() ?? "");
        if (scope) row.setAttribute("data-testid", `${ID}-scope-${scope}`);
      }
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [ready, t]);

  const openFind = () => {
    const chart = frame.current?.querySelector('[data-find-surface]');
    chart?.dispatchEvent(new KeyboardEvent("keydown", { key: "f", ctrlKey: true, metaKey: /Mac/.test(navigator.platform), bubbles: true }));
  };
  return (
    <div style={{ display: "flex", flexDirection: "column", gap: 8 }}>
      <div style={{ display: "flex", gap: 4 }}>
        <Button size="xs" data-testid={`${ID}-select-web`} onClick={() => useGitStore.getState().selectNestedRepo(WALKTHROUGH_ROOT, WALKTHROUGH_WEB)}>Select web repository</Button>
        <Button size="xs" data-testid={`${ID}-find-open`} onClick={openFind}>Find archived</Button>
      </div>
      <div ref={frame} data-testid={`${ID}-frame`} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width ?? 850, height: 620 }}>
        {ready ? <SyncProvider sdk={sdk} directory={WALKTHROUGH_ROOT}><RuntimeAPIContext.Provider value={api}>
          <WalkthroughView directory={WALKTHROUGH_ROOT} />
        </RuntimeAPIContext.Provider></SyncProvider> : null}
      </div>
    </div>
  );
}

function Scenarios() {
  const [state, setState] = useState(walkthroughViewStates[0]);
  const { setLocale } = useI18n();
  return (
    <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
      <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
        {walkthroughViewStates.map((entry) => <Button key={entry.name} data-testid={`${ID}-state-${entry.name}`} size="xs" onClick={() => setState(entry)}>{entry.name}</Button>)}
        <Button data-testid={`${ID}-arabic`} size="xs" onClick={() => void setLocale("ar")}>العربية</Button>
      </div>
      <Scene key={`${getRuntimeKey()}:${state.name}`} state={state} />
    </div>
  );
}

export function WalkthroughViewFixture() {
  return <LogoProviders><TooltipProvider><Scenarios /></TooltipProvider></LogoProviders>;
}
