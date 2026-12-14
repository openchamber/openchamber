import { useCallback, useEffect, useLayoutEffect, useRef, useState } from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { PullRequestSection } from "@/components/views/git/PullRequestSection";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useI18n } from "@/lib/i18n";
import type { RuntimeAPIs, SourceControlBindingRead } from "@/lib/api/types";
import { changeRequestCopy } from "@/lib/source-control/changeRequestCopy";
import { githubLikeDescriptor, gitlabLikeDescriptor, changeHostDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { getSourceControlStatusKey, useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { SyncProvider } from "@/sync/sync-context";

import { createWebAPIs } from "../../../../web/src/api/index";
import { PR_BASES, PR_BODY, PR_BRANCH, PR_SECTION_ID, PR_SETTLED_ID, PR_TITLE, prChange, prContext, prDirectory, prProject, prStates, prStatus } from "../../../src/ui/pull-request-section.states";
import type { PrFixture } from "../../../src/ui/pull-request-section.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";

const ID = PR_SECTION_ID;
const web = createWebAPIs();
const sdk = OpenCode.make({ baseUrl: "http://pr.example.test", fetch: () => new Promise<Response>(() => {}) });
const preference = "openchamber:pr-create-as-draft:v1";
const hang = <T,>() => new Promise<T>(() => {});
const providerFor = (state: PrFixture) => state.review ? changeHostDescriptor() : state.provider === "gitlab" ? gitlabLikeDescriptor() : githubLikeDescriptor();

function Scene({ state }: { state: PrFixture }) {
  const { t } = useI18n();
  const [api, setAPI] = useState<RuntimeAPIs | null>(null);
  const frame = useRef<HTMLDivElement>(null);
  const [settled, setSettled] = useState(false);
  const [refreshBusy, setRefreshBusy] = useState(false);
  const inflight = useRef(0);
  const settle = useCallback(() => {
    if (inflight.current !== 0) return;
    requestAnimationFrame(() => requestAnimationFrame(() => { if (inflight.current === 0) setSettled(true); }));
  }, []);
  const track = useCallback(<T,>(read: Promise<T>): Promise<T> => {
    inflight.current += 1;
    setSettled(false);
    return read.finally(() => {
      inflight.current -= 1;
      settle();
    });
  }, [settle]);
  const branch = state.branch ?? PR_BRANCH;
  const directory = prDirectory(state);
  useLayoutEffect(() => {
    const previousFetch = window.fetch;
    const previousStatus = useGitHubPrStatusStore.getState();
    const previousProviders = useSourceControlProviderRegistry.getState();
    const previousAuth = useSourceControlAuthStore.getState();
    const previousDraft = localStorage.getItem(preference);
    localStorage.removeItem(preference);
    const descriptor = providerFor(state);
    const context = prContext(state);
    const endpoint = { displayUrl: prProject(state).url, fingerprint: "fixture" };
    const host = { provider: context.provider, instance: context.instance };
    const user = { ...host, id: "7", username: "reviewer" };
    const repo = { repositoryId: context.repositoryId, configRevision: "config", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] };
    const binding: SourceControlBindingRead = state.binding === "missing"
      ? { status: "missing", repository: repo, binding: null, revision: 1 }
      : { status: "bound", repository: repo, revision: 1, binding: {
        repositoryId: context.repositoryId, revision: 1, state: "bound", configRevision: "config",
        providers: [{ ...host, accountId: context.accountId, primaryRemote: "origin", readiness: "ready", endpoint }],
        remotes: [], auxiliary: [],
      } };
    const auth = {
      ...host, status: state.binding === "missing" ? "disconnected" as const : "connected" as const,
      connected: state.binding !== "missing", user,
      accounts: state.binding === "missing" ? [] : [{
        id: context.accountId, credentialId: context.accountId, credentialRevision: 1, providerUserId: "7",
        providerUserStatus: "available" as const, user, current: true, source: "oauth" as const, status: "valid" as const,
      }],
    };
    const key = getSourceControlStatusKey(context, branch);
    const parentKey = getSourceControlStatusKey(context, "main");
    const statuses = useGitHubPrStatusStore.getState();
    statuses.ensureEntry(key);
    statuses.ensureEntry(parentKey);
    let current = prStatus(state);
    const publishStatus = () => useGitHubPrStatusStore.setState(({ entries }) => {
      const next = {
        [key]: { ...entries[key], status: current, error: state.statusError ? "Connection refused" : null, isInitialStatusResolved: state.binding !== "pending", lastRefreshAt: Date.now() },
      };
      if (state.stacked) next[parentKey] = { ...next[key], status: { ...current, branch: "main", defaultBranch: "trunk", changeRequest: prChange(state, 17) } };
      return { entries: next };
    });
    useGitHubPrStatusStore.setState({ refresh: async () => { publishStatus(); }, startWatching: () => {}, stopWatching: () => {} });
    publishStatus();
    useSourceControlProviderRegistry.setState({ ordered: [descriptor], byId: new Map([[descriptor.id, descriptor]]), status: "ready", holdsList: true });
    useSourceControlAuthStore.setState({ entries: {
      [getSourceControlAuthKey(context)]: { status: auth, isLoading: false, hasChecked: true },
      [getSourceControlAuthKey(host)]: { status: auth, isLoading: false, hasChecked: true },
    } });
    let capabilityReads = 0;
    let bindingsRead = 0;
    const authMethods = { device: { available: false }, pat: { available: true }, cli: { available: false } };
    setAPI({ ...web, sourceControl: {
      ...web.sourceControl,
      repositoryBinding: () => {
        bindingsRead += 1;
        if (state.binding === "pending") return hang<SourceControlBindingRead>();
        if (state.binding === "error" && bindingsRead === 1) return track(Promise.reject(new Error("Binding unavailable")));
        return track(Promise.resolve(binding));
      },
      authStatus: () => track(Promise.resolve(auth)),
      capabilities: () => {
        capabilityReads += 1;
        if (state.capability === "loading") return hang<never>();
        if (state.capability === "error" && capabilityReads === 1) return track(Promise.reject(new Error("Capabilities unavailable")));
        return track(Promise.resolve({ identity: host, authentication: true, authenticationMethods: authMethods, multipleAccounts: false, projects: true, issues: true,
          changeRequests: state.capability !== "unsupported", draftChangeRequests: true, mergeChangeRequests: true, ci: true }));
      },
      projectUpstream: () => track(Promise.resolve({ identity: host, isFork: Boolean(state.upstream), upstream: state.upstream ? prProject(state, true) : null })),
      projectBranches: () => track(Promise.resolve(["trunk", "release"])),
      references: () => hang<never>(),
      changeRequestContext: () => hang<never>(),
      refreshProviderReads: async () => {},
      changeRequestCreate: (request) => {
        if (state.createPending) return hang<never>();
        if (state.createError) return track(Promise.reject(new Error("Create failed")));
        current = { ...current, changeRequest: { ...prChange(state, 43), title: request.title, body: request.body, draft: Boolean(request.draft) } };
        publishStatus();
        return track(Promise.resolve({ status: "succeeded" as const, actor: { ...host, providerAccountId: "7" }, target: { ...context, project: prProject(state), number: 43 }, replayed: false, result: {} }));
      },
    } });
    window.fetch = (request, init) => {
      const pathname = new URL(request instanceof Request ? request.url : String(request), location.href).pathname;
      if (pathname === "/api/git/pr-description") {
        if (state.generatePending) return hang<Response>();
        if (state.generateError) return track(Promise.resolve(Response.json({ error: "Description could not be generated" }, { status: 502 })));
        return track(Promise.resolve(Response.json({ title: PR_TITLE, body: PR_BODY })));
      }
      if (pathname === "/api/git/log") {
        const preflight = state.preflight;
        if (preflight?.status === "loading") return hang<Response>();
        if (preflight?.status === "error") return track(Promise.resolve(Response.json({ error: "Could not read commits" }, { status: 502 })));
        const entries = preflight?.status === "ready" ? Array.from({ length: preflight.commits }, (_, index) => ({
          hash: String(index + 1).repeat(40), message: preflight.subject, body: preflight.missing === "none" ? `Change-Id: I${"1".repeat(40)}` : "Update preview",
          author_name: "Fixture", author_email: "fixture@example.test", date: "2026-01-01T00:00:00Z",
        })) : [];
        return track(Promise.resolve(Response.json({ all: entries, latest: entries[0] ?? null, total: entries.length })));
      }
      if (pathname.startsWith("/api/")) return track(Promise.resolve(Response.json({ error: "No fixture response" }, { status: 404 })));
      return previousFetch(request, init);
    };
    return () => {
      window.fetch = previousFetch;
      if (previousDraft === null) localStorage.removeItem(preference);
      else localStorage.setItem(preference, previousDraft);
      useGitHubPrStatusStore.setState(previousStatus);
      useSourceControlProviderRegistry.setState(previousProviders);
      useSourceControlAuthStore.setState(previousAuth);
    };
  }, [branch, state, track]);
  useEffect(() => {
    if (api) settle();
  }, [api, settle]);
  useLayoutEffect(() => {
    const root = frame.current;
    if (!root) return;
    const term = providerFor(state).terminology.changeRequest;
    const local = <K extends Parameters<typeof changeRequestCopy>[0]>(key: K) => t(changeRequestCopy(key, term));
    const controls = new Map([
      [local("gitView.pr.actions.refreshAria"), "refresh"], [local("gitView.pr.actions.openSettings"), "settings"],
      [local("gitView.pr.generate.optionsAria"), "generate-options"], [local("gitView.pr.generate.removeNotesAria"), "remove-notes"],
      [local("gitView.pr.createKindAria"), "create-kind"], [local("gitView.pr.actions.createPr"), "create"],
      [local("gitView.pr.actions.createDraftPr"), "create"], [local("gitView.pr.actions.pushAndCreatePr"), "create"],
      [local("gitView.pr.actions.pushAndCreateDraftPr"), "create"], [local("gitView.commit.generate"), "generate"],
      [local("gitView.pr.field.baseBranch"), "base"], [local("gitView.change.push.forReview"), "push-review"],
    ]);
    const tag = () => {
      const content = root.firstElementChild;
      if (!content) return;
      content.setAttribute("data-testid", ID);
      if (content.tagName === "SECTION") {
        const body = Array.from(content.children).find((child) => child.classList.contains("py-3") && child.classList.contains("gap-3"));
        body?.setAttribute("data-testid", `${ID}-body`);
        body?.lastElementChild?.setAttribute("data-testid", `${ID}-form`);
      }
      for (const button of content.querySelectorAll("button")) {
        const text = button.getAttribute("aria-label") ?? button.textContent?.trim() ?? "";
        const match = controls.get(text);
        if (match) button.setAttribute("data-testid", `${ID}-${match}`);
      }
      content.querySelector(`input[placeholder="${local("gitView.pr.placeholder.title")}"]`)?.setAttribute("data-testid", `${ID}-title`);
      content.querySelector(`textarea[placeholder="${local("gitView.pr.placeholder.whatChanged")}"]`)?.setAttribute("data-testid", `${ID}-description-field`);
      content.querySelector(`textarea[placeholder="${local("gitView.pr.placeholder.additionalContext")}"]`)?.setAttribute("data-testid", `${ID}-notes`);
      for (const menuItem of document.querySelectorAll('[role="menuitem"], [role="menuitemradio"]')) {
        const names = new Map([[local("gitView.pr.generate.withNotes"), "with-notes"], [local("gitView.pr.actions.createPr"), "ready"], [local("gitView.pr.actions.createDraftPr"), "draft"]]);
        const id = names.get(menuItem.textContent?.trim() ?? "");
        if (id) menuItem.setAttribute("data-testid", `${ID}-${id}`);
      }
    };
    const observe = () => {
      tag();
      setRefreshBusy(Array.from(root.querySelectorAll(`[data-testid="${ID}-refresh"]`)).some((button) => button.hasAttribute("disabled")));
    };
    const observer = new MutationObserver(observe);
    observer.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ["disabled"] });
    observe();
    return () => observer.disconnect();
  }, [api, state, t]);
  return <div ref={frame} data-testid={`${ID}-frame`} dir={state.rtl ? "rtl" : "ltr"} style={{ width: state.width ?? 630, position: "relative" }}>
    {api ? <RuntimeAPIContext.Provider value={api}><SyncProvider sdk={sdk} directory={directory}>
      <PullRequestSection directory={directory} branch={branch} baseBranch={state.base ?? "main"}
        trackingBranch={state.unpublished ? undefined : `origin/${branch}`} ahead={state.ahead} remoteBranches={state.noBases ? [] : PR_BASES} />
    </SyncProvider></RuntimeAPIContext.Provider> : null}
    {settled && !refreshBusy ? <span data-testid={PR_SETTLED_ID} className="pointer-events-none absolute start-0 top-0 size-px" /> : null}
  </div>;
}

function Fixture() {
  const { setLocale } = useI18n();
  const [state, setState] = useState(prStates[0]);
  return <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
    <PortalsInFixture />
    <div style={{ display: "flex", gap: 4, flexWrap: "wrap" }}>
      {prStates.map((entry) => <Button key={entry.name} size="xs" data-testid={`${ID}-state-${entry.name}`} onClick={() => setState(entry)}>{entry.name}</Button>)}
      <Button size="xs" data-testid={`${ID}-arabic`} onClick={() => void setLocale("ar")}>العربية</Button>
    </div>
    <Scene key={state.name} state={state} />
  </div>;
}

export function PullRequestSectionFixture() {
  return <LogoProviders><TooltipProvider><Fixture /></TooltipProvider></LogoProviders>;
}
