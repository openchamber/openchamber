import { host, platform, signal, View } from "nsh";

import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import type { GitPushReviewIntent } from "@/lib/api/types";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { PullRequestSection } from "../../src/ui/pull-request-section";
import type { PullRequestSectionHost } from "../../src/ui/pull-request-section";
import { PR_BASES, PR_BODY, PR_BRANCH, PR_REFRESH_MS, PR_SECTION_ID, PR_SETTLED_ID, PR_TITLE, prChange, prContext, prDirectory, prProject, prStates, prStatus } from "../../src/ui/pull-request-section.states";
import type { PrFixture } from "../../src/ui/pull-request-section.states";
import { probe } from "../probe";

function Scene({ state }: { state: PrFixture }) {
  const context = prContext(state);
  const original = unknownProviderDescriptor(context.provider);
  const descriptor = {
    ...original,
    label: state.review ? "Review Host" : state.provider === "gitlab" ? "GitLab" : "GitHub",
    terminology: {
      ...original.terminology,
      changeRequest: state.review ? "change" as const : state.provider === "gitlab" ? "mergeRequest" as const : "pullRequest" as const,
      changeRequestPrefix: state.provider === "gitlab" ? "!" : "#",
    },
    features: { ...original.features, createByPush: Boolean(state.review) },
  };
  const branchStatus = signal(prStatus(state));
  const capability = signal(state.capability ?? "available");
  const refreshing = signal(0);
  const runtime: PullRequestSectionHost = {
    openSettings: probe("settings"),
    openExternal: (url) => probe(`external:${url}`)(),
    openWalkthrough: (target) => probe(`walkthrough:${target.directory}:${target.number}`)(),
    retryBinding: async () => { probe("retry-binding")(); },
    retryCapabilities: () => { capability.set("available"); probe("retry-capabilities")(); },
    onDraftKindChange: (draft) => probe(`draft:${draft}`)(),
    onRangeChange: (range) => probe(`range:${range.base}:${range.head}:${range.preflight}`)(),
    refresh: async (options) => {
      probe(`refresh:${options.force}:${options.silent ?? false}`)();
      if (options.silent) return;
      refreshing.update((count) => count + 1);
      try {
        await new Promise<void>((resolve) => setTimeout(resolve, PR_REFRESH_MS));
      } finally {
        setTimeout(() => refreshing.update((count) => count - 1), 0);
      }
    },
    refreshProviderReads: async (identity, item) => { probe(`provider-reads:${identity.provider}:${item.owner}/${item.repo}#${item.number}`)(); },
    generate: async (request) => {
      probe(`generate:${request.directory}:${request.base}:${request.head}:${request.context ?? ""}`)();
      if (state.generatePending) await new Promise<void>(() => {});
      if (state.generateError) throw new Error("Description could not be generated");
      return { title: PR_TITLE, body: PR_BODY };
    },
    create: async (request) => {
      probe(`create:${request.target.project.owner}:${request.target.base}:${request.target.head}:${request.title}:${request.draft}:${request.body ?? ""}`)();
      if (state.createPending) await new Promise<void>(() => {});
      if (state.createError) throw new Error("Create failed");
      branchStatus.set({ ...branchStatus(), changeRequest: prChange(state, 43) });
      return { status: "succeeded", actor: { ...context, providerAccountId: "fixture" }, target: { ...context, project: prProject(state), number: 43 }, replayed: false, result: {} };
    },
    addChangeId: async (directory, tip) => { probe(`change-id:${directory}:${tip}`)(); },
  };
  return <View testID={`${PR_SECTION_ID}-frame`} style={{ width: state.width ?? 630, direction: state.rtl ? "rtl" : "ltr" }}>
    {refreshing() === 0 ? <View testID={PR_SETTLED_ID} class="absolute start-0 top-0 size-px pointer-events-none" /> : null}
    <PullRequestSection testID={PR_SECTION_ID} directory={prDirectory(state)} branch={state.branch ?? PR_BRANCH}
      baseBranch={state.base ?? "main"} trackingBranch={state.unpublished ? undefined : `origin/${state.branch ?? PR_BRANCH}`} ahead={state.ahead}
      remoteBranches={state.noBases ? [] : PR_BASES} onGeneratedDescription={probe("generated")}
      descriptorOf={() => descriptor} descriptorRegistered={() => true} repositoryHost={context} authChecked hostAuthChecked
      binding={{ readContext: state.binding ? null : context, status: state.binding === "pending" ? "loading" : "ready", error: state.binding === "error" }}
      branchStatus={{ status: branchStatus(), isInitialStatusResolved: state.binding !== "pending", error: state.statusError ? "Connection refused" : null }}
      connected={!state.binding} capabilities={capability()} detectedUpstream={state.upstream ? { project: prProject(state, true), branches: ["trunk", "release"] } : null}
      parentChangeRequest={state.stacked ? prChange(state, 17) : null} changeIdPreflight={state.preflight} host={runtime}
      preview={{ detail: { status: "loading" }, refreshDetail: async () => { probe("preview-detail")(); } }}
      branchPush={{
        startOperation: () => ({ finish: () => {}, isCurrent: () => true, onOperation: () => {} }),
        preparePush: async () => async () => probe("publish")(),
        reviewPush: async (review: GitPushReviewIntent) => probe(`review:${review.target}:${review.topic ?? ""}:${review.hashtags?.join(",") ?? ""}`)(),
      }}
    />
  </View>;
}

export function PullRequestSectionFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const current = signal(prStates.find((state) => state.name === host.params.state) ?? prStates[0]);
  return <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
    <View class="flex-row flex-wrap gap-1">
      {prStates.map((state) => <Button size="xs" label={state.name} testID={`${PR_SECTION_ID}-state-${state.name}`} onPress={() => current.set(state)} />)}
      <Button size="xs" label="العربية" testID={`${PR_SECTION_ID}-arabic`} onPress={() => void showLocale("ar")} />
    </View>
    {() => { const state = current(); return <Scene state={state} />; }}
  </View>;
}
