import { host, platform, View } from "nsh";

import { PullRequestListPanel } from "../../src/ui/pull-request-list-panel";
import { gitlabDescriptor, pullRequestComparison, pullRequestListPanelStates } from "../../src/ui/pull-request-list-panel.states";
import { probe } from "../probe";

export function PullRequestListPanelFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pullRequestListPanelStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, height: state.height, direction: state.direction }}>
          <PullRequestListPanel
            testID={state.id}
            comparison={pullRequestComparison({
              ...state.comparison,
              setQuery: (query) => probe(`query:${state.id}:${query}`)(),
              refresh: () => {
                probe(`refresh:${state.id}`)();
                return Promise.resolve();
              },
              loadMore: () => {
                probe(`more:${state.id}`)();
                return Promise.resolve();
              },
            })}
            onSelect={(pr) => probe(`select:${state.id}:${pr.number}`)()}
            descriptor={state.comparison.provider === "gitlab" ? gitlabDescriptor : undefined}
            filterChoices={state.filterChoices}
            focusSelected={state.focusSelected}
            onFocused={probe(`focused:${state.id}`)}
          />
        </View>
      ))}
    </View>
  );
}
