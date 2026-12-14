import { useLayoutEffect, useState } from "react";

import { AppLinkConfirmDialog } from "@/components/chat/AppLinkConfirmDialog";
import { NewWorktreeDialog } from "@/components/session/NewWorktreeDialog";
import { Button } from "@/components/ui/button";
import { TooltipProvider } from "@/components/ui/tooltip";
import { createRepositoriesServer, remoteRoutes, status } from "@/components/views/git/repositoriesServer.fixture";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { useGuestsStore } from "@/lib/guests/store";
import { useI18n } from "@/lib/i18n";
import { changeHostDescriptor, githubLikeDescriptor } from "@/lib/source-control/providers/descriptor.fixture";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { unknownTrackerDescriptor } from "@/lib/trackers/descriptor";
import { useTrackerRegistry } from "@/lib/trackers/registry";
import { useGitStore } from "@/stores/useGitStore";
import { getSourceControlAuthKey, useSourceControlAuthStore } from "@/stores/useSourceControlAuthStore";
import { useTrackerAuthStore } from "@/stores/useTrackerAuthStore";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { createWebAPIs } from "../../../../web/src/api/index";
import { WORKTREE_BRANCHES, WORKTREE_GUEST, WORKTREE_ID, WORKTREE_PATH, WORKTREE_PROJECT, worktreeContext, worktreeStates } from "../../../src/ui/new-worktree-dialog.states";
import type { WorktreeFixture } from "../../../src/ui/new-worktree-dialog.states";
import { LogoProviders } from "./openchamber-logo";
import { PortalsInFixture } from "./portals";

const ID = WORKTREE_ID;
const api = createWebAPIs();
const config = (command: boolean) => ({
  trust: { hash: null, trusted: true }, setupWorktree: ["trusted-project-setup"], setupWorktreeWait: false,
  projectActions: [], projectActionsPrimaryId: null, draftStarters: [],
  shared: { status: "missing", path: ".openchamber/project.json", setupWorktree: [], setupWorktreeWait: null, projectActions: [], draftStarters: [], plansDir: null },
  personal: {
    setupWorktree: ["trusted-project-setup"], setupWorktreeWait: null, setupWorktreeMode: "append",
    createWorktreeCommand: command ? "fixture-create-worktree" : "",
    projectActions: [], projectActionsPrimaryId: null, draftStarters: [], hiddenSharedActionIds: [], sharedTrust: null,
  },
});

function Scene({ state }: { state: WorktreeFixture }) {
  const { t, direction } = useI18n();
  const [ready, setReady] = useState(false);
  const [open, setOpen] = useState(!state.closed);
  useLayoutEffect(() => {
    const previousFetch = window.fetch;
    const previousRandom = Math.random;
    const previousMobile = useUIStore.getState().isMobile;
    const previousGit = useGitStore.getState();
    const previousSession = useSessionUIStore.getState();
    const previousAuth = useSourceControlAuthStore.getState();
    const previousRegistry = useSourceControlProviderRegistry.getState();
    const previousGuests = useGuestsStore.getState();
    const previousTrackers = useTrackerRegistry.getState();
    const previousTrackerAuth = useTrackerAuthStore.getState();
    const provider = state.selection?.source === "repository" ? state.selection.reference.provider : "github";
    const context = worktreeContext(provider);
    const descriptors = provider === "review-host" ? [changeHostDescriptor(), githubLikeDescriptor()] : [githubLikeDescriptor(), changeHostDescriptor()];
    const endpoint = { displayUrl: provider === "review-host" ? "https://review.example.test/tools/app" : "https://github.com/tools/app", fingerprint: "fetch" };
    const user = { provider, instance: context.instance, id: "7", username: "reviewer" };
    const authKey = getSourceControlAuthKey(context);
    const fallback = remoteRoutes("worktree");
    const server = createRepositoriesServer(WORKTREE_PROJECT.path, [], true, new Map([[WORKTREE_PROJECT.path, status("main", [])]]), [], (request) => {
      const { url, body } = request;
      if (url.pathname === "/api/source-control/binding" && !state.offline) return Response.json({
        repository: { repositoryId: "repo", configRevision: "config", bare: false, remotes: [{ name: "origin", fetch: endpoint, push: endpoint }] }, revision: 1,
        binding: { repositoryId: "repo", configRevision: "config", revision: 1, state: "bound",
          providers: [{ provider, instance: context.instance, accountId: context.accountId, primaryRemote: "origin", readiness: "ready", endpoint }], remotes: [], auxiliary: [] },
      });
      if (url.pathname === "/api/git/branches") return Response.json(WORKTREE_BRANCHES);
      if (url.pathname === "/api/git/worktrees/validate") return Response.json(state.busyBranch
        ? { ok: false, errors: [{ code: "branch_in_use", message: "Already checked out" }] }
        : state.validationError ? { ok: false, errors: [{ code: "worktree_exists", message: "This worktree folder is already used" }] } : { ok: true, errors: [] });
      if (url.pathname === "/api/git/worktrees") {
        if (!body.worktreeName) return Response.json([]);
        if (state.createError) return Response.json({ error: "Cannot create the worktree" }, { status: 422 });
        return Response.json({
          path: WORKTREE_PATH, name: body.worktreeName, branch: body.branchName ?? body.existingBranch,
          provenance: state.trusted ? { kind: "contributor-fork" } : undefined,
        });
      }
      return fallback(request);
    });
    Math.random = () => 0;
    useUIStore.setState({ isMobile: Boolean(state.mobile) });
    useGitStore.setState({ directories: new Map() });
    useSessionUIStore.setState({ availableWorktreesByProject: new Map() });
    useGuestsStore.setState({ guests: state.name === "guest" ? [WORKTREE_GUEST] : [] });
    const tracker = { ...unknownTrackerDescriptor("linear"), name: "Linear" };
    const trackers = state.name === "tracker" ? [tracker] : [];
    useTrackerRegistry.setState({ ordered: trackers, served: trackers, byId: new Map(trackers.map((entry) => [entry.id, entry])), status: "ready", holdsList: true });
    useTrackerAuthStore.setState({ entries: state.name === "tracker" ? { linear: { status: { connected: true }, hasChecked: true, isLoading: false } } : {} });
    useSourceControlProviderRegistry.setState({
      ordered: descriptors, byId: new Map(descriptors.map((descriptor) => [descriptor.id, descriptor])), status: "ready", holdsList: true,
    });
    useSourceControlAuthStore.setState({ entries: {
      [authKey]: { status: {
        provider, instance: context.instance, status: state.offline ? "disconnected" : "connected", connected: !state.offline, user,
        accounts: state.offline ? [] : [{ id: context.accountId, credentialId: context.accountId, credentialRevision: 1,
          providerUserId: "7", providerUserStatus: "available", user, current: true, source: "oauth", status: "valid" }],
      }, hasChecked: true, isLoading: false },
    } });
    window.fetch = async (input, init) => {
      const url = new URL(input instanceof Request ? input.url : String(input), location.href);
      if (url.pathname.startsWith("/api/projects/") && url.pathname.endsWith("/config")) return Response.json(config(Boolean(state.command)));
      if (url.pathname === "/api/guests") return Response.json({ guests: state.name === "guest" ? [WORKTREE_GUEST] : [] });
      if ((state.loading && url.pathname === "/api/git/branches") || (state.keepCreating && url.pathname === "/api/git/worktrees" && init?.method === "POST")) return new Promise<Response>(() => {});
      if (url.pathname === "/api/git/worktrees/checkout-trust") return Response.json(init?.method === "POST" ? { state: "skipped" }
        : { state: "awaiting-trust", digest: "a".repeat(64), actions: [{ kind: "setup-command", label: "trusted-project-setup" }] });
      if (url.pathname.startsWith("/api/git/") || url.pathname.startsWith("/api/source-control/")) return server.respond(input, init);
      if (url.pathname.startsWith("/api/")) return Response.json({ error: "No fixture response" }, { status: 404 });
      return previousFetch(input, init);
    };
    const refreshNames = (event: KeyboardEvent) => {
      if (event.key !== "F6") return;
      event.preventDefault();
      useSessionUIStore.setState({ availableWorktreesByProject: new Map(useSessionUIStore.getState().availableWorktreesByProject) });
    };
    document.addEventListener("keydown", refreshNames);
    setReady(true);
    return () => {
      window.fetch = previousFetch;
      Math.random = previousRandom;
      useUIStore.setState({ isMobile: previousMobile });
      useGitStore.setState(previousGit);
      useSessionUIStore.setState(previousSession);
      useSourceControlAuthStore.setState(previousAuth);
      useSourceControlProviderRegistry.setState(previousRegistry);
      useGuestsStore.setState(previousGuests);
      useTrackerRegistry.setState(previousTrackers);
      useTrackerAuthStore.setState(previousTrackerAuth);
      document.removeEventListener("keydown", refreshNames);
    };
  }, [state]);
  useLayoutEffect(() => {
    const tag = () => {
      const dialogs = Array.from(document.querySelectorAll('[role="dialog"], #mobile-overlay-root > div'));
      const panel = dialogs.find((element) => element.querySelector('input[placeholder]') && element.textContent?.includes(t("session.newWorktree.title")));
      if (!panel) return;
      panel.setAttribute("data-testid", ID);
      panel.setAttribute("dir", state.rtl ? "rtl" : direction);
      const parts = [
        [t("session.newWorktree.mode.newBranch"), "new-branch"], [t("session.newWorktree.mode.existingBranch"), "existing-branch"],
        [t("session.newWorktree.mode.fromItem"), "from-item"], [t("session.newWorktree.mr.item"), "from-item"],
        [t("session.newWorktree.change.item"), "from-item"],
        [t("session.newWorktree.actions.cancel"), "cancel"], [t("session.newWorktree.actions.createWorktree"), "create"],
        [t("session.newWorktree.actions.creating"), "create"], [t("session.newWorktree.actions.unlink"), "unlink"],
        [t("session.newWorktree.fetchBranches"), "fetch"], [t("session.newWorktree.resetToMatchBranchName"), "sync-folder"],
      ];
      for (const control of panel.querySelectorAll("button, [role=button]")) {
        const text = control.textContent ?? "";
        const aria = control.getAttribute("aria-label");
        const match = parts.find(([label]) => aria === label || text === label || control.firstElementChild?.nextElementSibling?.firstElementChild?.textContent === label);
        if (match) control.setAttribute("data-testid", `${ID}-${match[1]}`);
        if (aria?.includes("GitHub") || aria?.includes("Review Host")) control.setAttribute("data-testid", `${ID}-repository`);
        if (aria?.includes("Linear")) control.setAttribute("data-testid", `${ID}-tracker-linear`);
        if (aria?.includes(WORKTREE_GUEST.name)) control.setAttribute("data-testid", `${ID}-guest-${WORKTREE_GUEST.id}`);
        if (control.querySelector('use[href="#oc-external-link"]')) control.setAttribute("data-testid", `${ID}-open-item`);
      }
      panel.querySelector('a:has(use[href="#oc-external-link"])')?.setAttribute("data-testid", `${ID}-open-item`);
      panel.querySelector(`input[placeholder="${t("session.newWorktree.branchNamePlaceholder")}"]`)?.setAttribute("data-testid", `${ID}-branch`);
      panel.querySelector(`input[placeholder="${t("session.newWorktree.worktreeDirectoryPlaceholder")}"]`)?.setAttribute("data-testid", `${ID}-folder`);
      const footer = panel.querySelector(`[data-testid="${ID}-cancel"]`)?.parentElement?.parentElement;
      footer?.setAttribute("data-testid", `${ID}-footer`);
      const fields = panel.querySelector("section")?.parentElement;
      (state.mobile ? fields : fields?.parentElement)?.setAttribute("data-testid", `${ID}-body`);
      const pickers = Array.from(panel.querySelectorAll('button[aria-haspopup], button:has(use[href="#oc-git-branch"])'));
      pickers[0]?.setAttribute("data-testid", `${ID}-${pickers.length === 1 ? "base-picker" : "existing-picker"}`);
      if (pickers.length > 1) pickers[1]?.setAttribute("data-testid", `${ID}-base-picker`);
    };
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, [direction, ready, state, t]);
  return <div data-testid={`${ID}-frame`} dir={state.rtl ? "rtl" : direction}>
    <div style={{ display: "flex", gap: 8 }}>
      <Button data-testid={`${ID}-open`} size="xs" onClick={() => setOpen(true)}>Open dialog</Button>
      <Button data-testid={`${ID}-other-draft`} size="xs" onClick={() => useSessionUIStore.setState({ newSessionDraft: { ...useSessionUIStore.getState().newSessionDraft, workDraftId: "later-draft" } })}>Open another draft</Button>
      <Button data-testid={`${ID}-refresh-names`} size="xs" onClick={() => useSessionUIStore.setState({ availableWorktreesByProject: new Map(useSessionUIStore.getState().availableWorktreesByProject) })}>Refresh worktree names</Button>
    </div>
    {ready ? <RuntimeAPIContext.Provider value={api}>
      <NewWorktreeDialog open={open} onOpenChange={setOpen} project={WORKTREE_PROJECT} initialSelection={state.selection} initialSourceBranch={state.sourceBranch} />
      <AppLinkConfirmDialog />
    </RuntimeAPIContext.Provider> : null}
  </div>;
}

function Fixture() {
  const { setLocale } = useI18n();
  const [state, setState] = useState(worktreeStates[0]);
  return <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
    <PortalsInFixture />
    <div style={{ display: "flex", flexWrap: "wrap", gap: 4 }}>
      {worktreeStates.map((entry) => <Button key={entry.name} data-testid={`${ID}-state-${entry.name}`} size="xs" onClick={() => setState(entry)}>{entry.name}</Button>)}
      <Button data-testid={`${ID}-arabic`} size="xs" onClick={() => void setLocale("ar")}>العربية</Button>
    </div>
    <Scene key={state.name} state={state} />
  </div>;
}

export function NewWorktreeDialogFixture() {
  return <LogoProviders><TooltipProvider><Fixture /></TooltipProvider></LogoProviders>;
}
