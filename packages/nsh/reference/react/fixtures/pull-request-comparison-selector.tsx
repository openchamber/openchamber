import { PullRequestComparisonSelector } from "@/components/views/git/PullRequestComparisonSelector";
import { DEFAULT_PULL_REQUEST_FILTER } from "@/components/views/git/pullRequestFilter";
import { TooltipProvider } from "@/components/ui/tooltip";
import type { usePullRequestComparison } from "@/hooks/usePullRequestComparison";
import { I18nProvider, useI18n } from "@/lib/i18n";

import { pullRequestComparisonSelectorStates } from "../../../src/ui/pull-request-comparison-selector.states";
import type { PullRequestComparisonSelectorState } from "../../../src/ui/pull-request-comparison-selector.states";
import { PortalsInFixture } from "./portals";
import { Tag, Tagger } from "./tag";

const resolved = async () => undefined;

const comparisonFor = (state: PullRequestComparisonSelectorState): ReturnType<typeof usePullRequestComparison> => ({
  enabled: true,
  readContext: null,
  provider: "github",
  diffUnavailable: false,
  selectedSource: state.data.selectedSource,
  prs: [...state.data.prs],
  visiblePrs: [...state.data.prs],
  query: "",
  setQuery: () => undefined,
  filter: DEFAULT_PULL_REQUEST_FILTER,
  setFilter: () => undefined,
  stateQualifier: null,
  peopleQualifier: null,
  loading: state.data.loading,
  loadingMore: false,
  hasMore: state.data.hasMore,
  incompleteProjectIds: [...state.data.incompleteProjectIds],
  error: state.data.error,
  refresh: resolved,
  revalidate: resolved,
  loadMore: resolved,
  select: () => undefined,
});

function FilterTagger() {
  const { t } = useI18n();
  const label = t("references.picker.filter.label");
  return <Tagger apply={() => {
    const trigger = document.querySelector('[data-testid$="-selector-trigger"][aria-expanded="true"]');
    const id = trigger?.getAttribute("data-testid")?.replace(/-trigger$/, "");
    if (!id) return;
    const filter = [...document.querySelectorAll("button")].find((button) => button !== trigger && button.getAttribute("aria-label") === label);
    filter?.setAttribute("data-testid", `${id}-filter`);
  }} />;
}

export function PullRequestComparisonSelectorFixture() {
  return (
    <I18nProvider>
      <TooltipProvider>
        <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
          {pullRequestComparisonSelectorStates.map((state) => (
            <div key={state.id} dir={state.direction} data-testid={`${state.id}-frame`} style={{ width: state.width }}>
              <Tag id={state.id}>
                <div
                  style={{ display: "flex", alignItems: "center" }}
                  ref={(element) => element?.querySelector("button")?.setAttribute("data-testid", `${state.id}-selector-trigger`)}
                >
                  <PullRequestComparisonSelector comparison={comparisonFor(state)} mobile={state.mobile} />
                </div>
              </Tag>
            </div>
          ))}
          <FilterTagger />
          <PortalsInFixture />
        </div>
      </TooltipProvider>
    </I18nProvider>
  );
}
