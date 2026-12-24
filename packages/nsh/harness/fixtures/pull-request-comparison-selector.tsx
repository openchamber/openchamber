import { host, platform, signal, View } from "nsh";

import { PullRequestComparisonSelector } from "../../src/ui/pull-request-comparison-selector";
import { DEFAULT_PULL_REQUEST_FILTER } from "../../src/ui/pull-request-filter-button";
import type { PullRequestComparison } from "../../src/ui/pull-request-comparison-selector";
import { pullRequestComparisonSelectorStates } from "../../src/ui/pull-request-comparison-selector.states";
import type { PullRequestComparisonSelectorState } from "../../src/ui/pull-request-comparison-selector.states";
import { probe } from "../probe";

const comparisonFor = (state: PullRequestComparisonSelectorState): PullRequestComparison => {
  const query = signal("");
  const selected = signal(state.data.selectedSource);
  return {
    enabled: true,
    readContext: null,
    provider: "github",
    diffUnavailable: false,
    get selectedSource() {
      return selected();
    },
    prs: [...state.data.prs],
    visiblePrs: [...state.data.prs],
    get query() {
      return query();
    },
    setQuery: (next) => query.update((previous) => (next instanceof Function ? next(previous) : next)),
    filter: DEFAULT_PULL_REQUEST_FILTER,
    setFilter: () => undefined,
    stateQualifier: null,
    peopleQualifier: null,
    loading: state.data.loading,
    loadingMore: false,
    hasMore: state.data.hasMore,
    incompleteProjectIds: [...state.data.incompleteProjectIds],
    error: state.data.error,
    refresh: async () => probe(`${state.id}:refresh`)(),
    revalidate: async () => probe(`${state.id}:revalidate`)(),
    loadMore: async () => probe(`${state.id}:load-more`)(),
    select: (pr) => {
      probe(`${state.id}:select:${pr.number}`)();
      selected.set({ kind: "pr", number: pr.number, sourceRepo: { owner: pr.project.owner, repo: pr.project.name } });
    },
  };
};

export function PullRequestComparisonSelectorFixture() {
  const cases = pullRequestComparisonSelectorStates.map((state) => ({ state, comparison: comparisonFor(state) }));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {cases.map(({ state, comparison }) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <View testID={state.id} class="flex-row items-center">
            <PullRequestComparisonSelector testID={`${state.id}-selector`} comparison={comparison} mobile={state.mobile} filterChoices={state.data.filterChoices} />
          </View>
        </View>
      ))}
    </View>
  );
}
