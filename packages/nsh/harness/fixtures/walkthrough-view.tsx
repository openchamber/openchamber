import { host, signal, View } from "nsh";

import type { WalkthroughReview } from "@/components/views/walkthrough/useWalkthroughReview";
import { buildWalkthroughView } from "@/lib/walkthrough/model";
import type { WalkthroughTarget } from "@/lib/walkthrough/types";
import { unknownProviderDescriptor } from "@/lib/source-control/providers/descriptor";
import { useSourceControlProviderRegistry } from "@/lib/source-control/providers/registry";
import { useUIStore } from "@/stores/useUIStore";

import { showLocale } from "../../src/lib/i18n";
import { bridgeI18n } from "../../src/state/i18n-bridge";
import { Button } from "../../src/ui/button";
import { WalkthroughView } from "../../src/ui/walkthrough-view";
import type { WalkthroughViewProps } from "../../src/ui/walkthrough-view";
import { WALKTHROUGH_API, WALKTHROUGH_CONTEXT, WALKTHROUGH_PR, WALKTHROUGH_ROOT, WALKTHROUGH_VIEW_ID, WALKTHROUGH_WEB, walkthroughResult, walkthroughViewStates } from "../../src/ui/walkthrough-view.states";
import type { WalkthroughFixtureState } from "../../src/ui/walkthrough-view.states";
import { probe } from "../probe";

const github = { ...unknownProviderDescriptor("github"), label: "GitHub" };
useSourceControlProviderRegistry.setState({ byId: new Map([["github", github]]), ordered: [github], status: "ready", holdsList: true });

const ID = WALKTHROUGH_VIEW_ID;
const noop = () => {};
const complete = async () => {};

function Scenario(props: { state: WalkthroughFixtureState }) {
  const state = props.state;
  const repo = signal(state.activeNested ? WALKTHROUGH_API : WALKTHROUGH_ROOT);
  const choose = (next: string) => repo.set(next);
  const updates = signal(0);
  const branch = signal("feature");
  const refreshCommits = async () => {
    updates.set(updates() + 1);
    if (host.params.switchesBranch === "true") setTimeout(() => branch.set("other"), 1500);
  };
  const target = signal<WalkthroughTarget | undefined>(state.prUnavailable ? { source: WALKTHROUGH_PR, context: WALKTHROUGH_CONTEXT } : undefined);
  const source = signal(state.source);
  const stage = signal(state.stages === true);
  const collapsed = signal(false);
  const reviewed = signal(new Set<string>());
  const active = signal<string | null>(state.rendered ? "filter" : null);
  const search = signal(state.find === true);
  const query = signal(state.find ? "archived" : "");
  const result = state.rendered ? walkthroughResult() : null;
  const view = buildWalkthroughView(result);
  const goTo = (id: string) => active.set(id);
  const review = (): WalkthroughReview => ({
    entry: { status: stage() ? "generating" : state.error ? "error" : state.pending ? "loading" : "ready", stage: stage() ? "collecting" : null, result, readiness: null, error: null },
    view, isGenerating: stage(), showStages: stage(), stageProgress: { activeIndex: 0, completedCount: 0, holding: false },
    blocked: state.blocked ? { reason: state.blocked, model: undefined, requiredChars: 48000, availableChars: 2400 } : undefined,
    regenerateBlocked: undefined,
    errorMessage: state.error ? "Could not read review" : undefined,
    languageMissing: false, modelMissing: false, shownLocale: "en", activeLanguage: "en", selectLanguage: noop,
    activeModelId: "reader", activeProviderId: "fixture", hasActiveModel: true, modelProviders: ["fixture"], isStructuredOutputCapable: () => true,
    selectModel: noop, generateDisabled: false, handleGenerate: () => { stage.set(true); probe(`generate:${repo()}`)(); }, cancel: () => stage.set(false), retry: probe("review-retry"), switchToSavedModel: noop,
    activeStopId: active(), activeStopPosition: active() === "label" ? 2 : 1, visitedStopIds: active() ? new Set([active() ?? "filter"]) : new Set(),
    scrollToStopId: active(), clearScrollRequest: noop, handleActiveStopChange: goTo, handleSelectStop: goTo, step: (delta) => goTo(delta > 0 ? "label" : "filter"),
  });
  const repository = (): NonNullable<WalkthroughViewProps["repository"]> => (updates(), {
    rootIsGitRepo: !state.missingRepo, isGitRepo: !state.missingRepo,
    gitDirectory: state.missingRepo ? null : repo(),
    nestedRepos: state.discovering ? undefined : state.activeNested ? [WALKTHROUGH_API, WALKTHROUGH_WEB] : [],
    nestedRepoSelection: state.activeNested ? repo() : null,
    repositoryOptions: state.activeNested ? [WALKTHROUGH_ROOT, WALKTHROUGH_API, WALKTHROUGH_WEB] : null,
    repositoriesKnown: !state.discovering,
    unreadable: state.unreadable ? { directory: WALKTHROUGH_ROOT, message: "Permission denied" } : null,
  });
  const pr = (): NonNullable<WalkthroughViewProps["prComparison"]> => ({
    enabled: source() === "pr", readContext: WALKTHROUGH_CONTEXT, provider: "github", diffUnavailable: state.prUnavailable === true,
    selectedSource: state.prUnavailable ? WALKTHROUGH_PR : null,
    prs: [], visiblePrs: [], query: "", setQuery: noop,
    filter: { status: "open", people: "any", repository: "", author: "", labels: [] }, setFilter: noop, stateQualifier: null, peopleQualifier: null,
    loading: state.pending === true && source() === "pr", loadingMore: false, hasMore: false, incompleteProjectIds: [],
    error: state.error ? "Could not read pull requests" : null,
    refresh: complete, revalidate: complete, loadMore: complete, select: noop,
  });
  const notify = (input: Parameters<NonNullable<WalkthroughViewProps["onReview"]>>[0]) => {
    if (input.needsSourceSelection) probe(`pending:${input.directory}`)();
    else probe(`read:${input.directory}:${input.target.source.kind}`)();
  };

  return (
    <View class="gap-2">
      <View class="flex-row gap-1">
        <Button testID={`${ID}-select-web`} size="xs" label="Select web repository" onPress={() => choose(WALKTHROUGH_WEB)} />
        <Button testID={`${ID}-find-open`} size="xs" label="Find archived" onPress={() => { query.set("archived"); search.set(true); }} />
      </View>
      <View testID={`${ID}-frame`} style={{ width: state.width ?? 850, height: 620, direction: state.rtl ? "rtl" : "ltr" }}>
        <WalkthroughView testID={ID} directory={WALKTHROUGH_ROOT} headerFit={state.width ? "tight" : "full"}
          repository={repository()} currentBranch={state.missingRepo ? null : branch()} branches={["feature"]}
          branchComparison={{ base: null, source: null, resolved: !state.pending, revision: "fixture", shownBaseMissing: false }}
          commitComparison={{ selectedCommit: null, commits: [], loading: state.pending === true && source() === "commit", hasMore: false, error: state.error ? "Could not read commits" : null, refresh: refreshCommits, select: noop }}
          prComparison={pr()} readContext={WALKTHROUGH_CONTEXT} offersChangeRequests={!state.prUnavailable}
          requestedTarget={target()} requestTarget={(_directory, value) => target.set(value)} clearRequestedTarget={() => target.set(undefined)}
          onCompare={({ branch, commit, pr: choosingPr }) => source.set(choosingPr ? "pr" : commit ? "commit" : branch ? "branch" : undefined)}
          review={review()} onReview={notify}
          reviewedFiles={{
            reviewedPaths: reviewed(), totalFileCount: result ? 2 : 0, collapsedStopIds: collapsed() ? new Set(["filter", "label"]) : new Set(), allStopsCollapsed: collapsed(),
            toggleAllStopsCollapsed: () => collapsed.set(!collapsed()), toggleFileReviewed: (path) => {
              const next = new Set(reviewed());
              if (next.has(path)) next.delete(path);
              else next.add(path);
              reviewed.set(next);
            }, toggleStopCollapsed: () => collapsed.set(!collapsed()), expandStop: () => collapsed.set(false),
          }}
          find={{
            find: { isOpen: search(), open: () => search.set(true), close: () => search.set(false), query: query(), setQuery: (next) => query.set(next), matches: [], currentIndex: 0, currentMatch: null,
              isSearching: false, failedCount: 0, next: noop, previous: noop, openWithQuery: (value) => { query.set(value); search.set(true); } },
            focusNonce: 1, revealRequest: null, registerViewer: noop, scrollToLocation: noop, openOnWord: (_key, request) => { query.set(request.word); search.set(true); },
          }}
          onSelectRepository={(_root, selected) => choose(selected)} onRetryDiscovery={probe("repo-retry")}
        />
      </View>
    </View>
  );
}

export function WalkthroughViewFixture() {
  bridgeI18n();
  const state = signal(walkthroughViewStates.find((candidate) => candidate.name === host.params.state) ?? walkthroughViewStates[0]);
  useUIStore.getState().setWalkthroughTocWidth(220);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <View class="flex-row flex-wrap gap-1">
        {walkthroughViewStates.map((entry) => <Button testID={`${ID}-state-${entry.name}`} size="xs" label={entry.name} onPress={() => state.set(entry)} />)}
        <Button testID={`${ID}-arabic`} size="xs" label="العربية" onPress={() => void showLocale("ar")} />
      </View>
      {() => { const current = state(); return <Scenario state={current} />; }}
    </View>
  );
}
