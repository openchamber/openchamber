import { signal, untracked, View } from "nsh";

import { MobileRepositoryListEnd, MobileRepositoryRow } from "../../src/ui/mobile-repository-rows";
import { mobileRepositoryListEndStates, mobileRepositoryRowStates } from "../../src/ui/mobile-repository-rows.states";
import type { MobileRepositoryListEndState } from "../../src/ui/mobile-repository-rows.states";
import { probe } from "../probe";

function ListEnd(props: { state: MobileRepositoryListEndState }) {
  const { state } = props;
  const expanded = signal(state.cleanExpanded);
  return (
    <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <MobileRepositoryListEnd
        testID={state.id}
        clean={state.clean}
        unread={state.unread}
        incomplete={state.incomplete}
        discoveryFailed={state.discoveryFailed}
        followsOthers={state.followsOthers}
        activeDirectory={state.activeDirectory}
        cleanExpanded={expanded()}
        onToggleClean={() => {
          probe(`${state.id}:toggle`)();
          expanded.set(!untracked(expanded));
        }}
        onActivate={(directory) => probe(`${state.id}:activate:${directory}`)()}
        onRetry={(directory) => probe(`${state.id}:retry:${directory}`)()}
        onRetryDiscovery={probe(`${state.id}:retry-discovery`)}
      />
    </View>
  );
}

export function MobileRepositoryRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {mobileRepositoryRowStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <MobileRepositoryRow
            testID={state.id}
            repository={state.repository}
            shownCount={state.shownCount}
            active={state.active}
            onActivate={(directory) => probe(`${state.id}:activate:${directory}`)()}
          />
        </View>
      ))}
      {mobileRepositoryListEndStates.map((state) => (
        <ListEnd state={state} />
      ))}
    </View>
  );
}
