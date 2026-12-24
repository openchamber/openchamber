import { useLayoutEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { Button } from "@/components/ui/button";
import { BranchPullRequestPreview } from "@/components/views/git/BranchPullRequestPreview";
import { RuntimeAPIContext } from "@/contexts/runtimeAPIContext";
import { I18nProvider, useI18n } from "@/lib/i18n";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useProjectsStore } from "@/stores/useProjectsStore";
import { ChildStoreManager } from "@/sync/child-store";
import { SessionMessageLoader } from "@/sync/session-message-loader";
import { SyncRuntimeContext } from "@/sync/sync-runtime-context";

import { createWebAPIs } from "../../../../web/src/api";
import { branchChecks, branchPreviewContext, branchPreviewDetail, branchPreviewDirectory, branchPreviewProvider, branchPreviewReference, branchPreviewRequest, branchPreviewStack, branchPreviewStates } from "../../../src/ui/branch-pull-request-preview.states";
import type { BranchPreviewState } from "../../../src/ui/branch-pull-request-preview.states";
import { PortalsInFixture } from "./portals";
import { Tagger } from "./tag";

const stateFromDirectory = (directory: string) => branchPreviewStates.find((state) => branchPreviewDirectory(state) === directory) ?? "ready";
const endpoint = { displayUrl: "https://review.example.test/fixture/app", fingerprint: "fixture-endpoint" };
const remote = { name: "origin", fetch: endpoint, push: endpoint };
const noAuth = { available: false };
const childStores = new ChildStoreManager();
const runtimeKey = "branch-pull-request-preview-fixture";
const runtime = {
  childStores, runtimeKey,
  sdk: OpenCode.make({ baseUrl: location.origin, fetch: async () => Response.json([], { status: 200 }) }),
  messageLoader: new SessionMessageLoader(childStores, {
    sdk: { getSessionMessages: async () => { throw new Error("No sessions in the fixture"); } },
    runtimeKey,
  }),
  currentDirectory: { get: () => branchPreviewDirectory("ready"), subscribe: () => () => undefined },
};

function Fixture() {
  const { t } = useI18n();
  const [state, setState] = useState<BranchPreviewState>("ready");
  const [mounted, setMounted] = useState(false);
  const [apis] = useState(() => {
    const web = createWebAPIs();
    const provider = branchPreviewProvider;
    return {
      ...web,
      sourceControl: {
        ...web.sourceControl,
        providers: async () => [provider],
        authStatus: async (identity: { provider: string; instance: string }) => ({ ...identity, status: "disconnected" as const, connected: false as const }),
        capabilities: async (identity: { provider: string; instance: string }) => ({
          identity, authentication: false, authenticationMethods: { device: noAuth, pat: noAuth, cli: noAuth }, multipleAccounts: false,
          projects: true, issues: false, changeRequests: true, draftChangeRequests: false, mergeChangeRequests: false, ci: true,
        }),
        repositoryBinding: async (directory: string) => {
          const context = branchPreviewContext(stateFromDirectory(directory));
          const repository = { repositoryId: context.repositoryId, configRevision: "fixture", bare: false, remotes: [remote] };
          return { status: "bound" as const, repository, revision: 1, binding: {
            repositoryId: repository.repositoryId, revision: 1, configRevision: "fixture", state: "bound" as const,
            providers: [{ provider: context.provider, instance: context.instance, primaryRemote: "origin", accountId: context.accountId, readiness: "ready" as const, endpoint }],
            remotes: [], auxiliary: [],
          } };
        },
        references: async (context: { directory: string }) => ({
          connected: true as const, repo: null, items: [branchPreviewReference(stateFromDirectory(context.directory))], cursor: null, hasMore: false, total: 1,
        }),
        referenceDetail: async (context: { directory: string }) => {
          const current = stateFromDirectory(context.directory);
          if (current === "error") throw new Error("Review host unavailable");
          if (current === "loading") return new Promise<Awaited<ReturnType<typeof web.sourceControl.referenceDetail>>>(() => {});
          return { connected: true as const, detail: branchPreviewDetail(current) };
        },
        refreshProviderReads: async () => {},
        changeRequestContext: async (context: { directory: string; provider: string; instance: string }) => {
          const changeRequest = branchPreviewRequest(stateFromDirectory(context.directory));
          return { identity: context, project: changeRequest.project, changeRequest, issueComments: [], reviewComments: [], files: [], ci: { summary: branchChecks, runs: [] } };
        },
        referenceLabels: async () => [{ name: "fixtures", color: "773399" }],
        referenceReviewers: async () => [],
      },
    };
  });
  useLayoutEffect(() => {
    const projects = useProjectsStore.getState();
    const registry = useSourceControlProviderRegistry.getState();
    useSourceControlProviderRegistry.setState({
      ordered: [branchPreviewProvider], byId: new Map([[branchPreviewProvider.id, branchPreviewProvider]]), status: "ready", holdsList: true,
    });
    useProjectsStore.setState({ projects: branchPreviewStates.filter((item) => item !== "foreign").map((item) => ({ id: item, path: branchPreviewDirectory(item) })) });
    setMounted(true);
    return () => {
      useProjectsStore.setState(projects, true);
      useSourceControlProviderRegistry.setState(registry, true);
    };
  }, []);
  useLayoutEffect(() => {
    const tag = () => document.querySelector('[data-slot="dialog-content"]')?.setAttribute("data-testid", "branch-pull-checks-dialog");
    const observer = new MutationObserver(tag);
    observer.observe(document.body, { childList: true, subtree: true });
    tag();
    return () => observer.disconnect();
  }, []);
  return <RuntimeAPIContext.Provider value={apis}>
    <div className="flex w-fit flex-col gap-3 bg-background p-4">
      <div className="flex flex-wrap gap-1">
        {branchPreviewStates.map((item) => <Button key={item} data-testid={`branch-state-${item}`} size="xs" variant="ghost" onClick={() => setState(item)}>{item}</Button>)}
      </div>
      <div data-testid="branch-pull-frame" dir={state === "rtl" ? "rtl" : "ltr"} style={{ width: state === "rtl" ? 315 : 560, height: 650 }}>
        {mounted ? <BranchPullRequestPreview key={state} directory={branchPreviewDirectory(state)} context={branchPreviewContext(state)}
          changeRequest={branchPreviewRequest(state)} statusStack={branchPreviewStack} onChanged={async () => {}} /> : null}
      </div>
    </div>
    <Tagger apply={(root) => {
      const frame = root.querySelector('[data-testid="branch-pull-frame"]');
      frame?.querySelector("header")?.closest("section")?.setAttribute("data-testid", "branch-pull-preview");
      frame?.querySelector("header h3")?.setAttribute("data-testid", "branch-pull-preview-title");
      const revision = t("references.picker.preview.revision.label");
      frame?.querySelector(`[aria-label="${CSS.escape(revision)}"]`)?.setAttribute("data-testid", "branch-pull-preview-revision");
      for (const button of frame?.querySelectorAll("button") ?? []) {
        if (button.textContent?.trim() === t("references.picker.preview.checksPassed")) button.setAttribute("data-testid", "branch-pull-preview-checks");
      }
    }} />
    <PortalsInFixture />
  </RuntimeAPIContext.Provider>;
}

export function BranchPullRequestPreviewFixture() {
  return <I18nProvider><SyncRuntimeContext.Provider value={runtime}><Fixture /></SyncRuntimeContext.Provider></I18nProvider>;
}
