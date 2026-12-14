import { View } from "nsh";

import { PullRequestDrillHeader } from "../../src/ui/pull-request-drill-header";
import { pullRequestDrillHeaderStates } from "../../src/ui/pull-request-drill-header.states";
import { probe } from "../probe";

export function PullRequestDrillHeaderFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {pullRequestDrillHeaderStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <PullRequestDrillHeader
            testID={state.id}
            source={state.source}
            entry={state.entry}
            reference={state.reference}
            term={state.term}
            refreshing={state.refreshing}
            focusOnMount={false}
            onFocused={probe(`${state.id}:focused`)}
            onBack={probe(`${state.id}:back`)}
            onRefresh={probe(`${state.id}:refresh`)}
            revisionSuffix={(source) => (source.revision ? ` @${source.revision.slice(0, 7)}` : "")}
          />
        </View>
      ))}
    </View>
  );
}
