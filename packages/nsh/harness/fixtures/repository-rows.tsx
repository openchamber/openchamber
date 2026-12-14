import { View } from "nsh";

import { RepositoryListEnd, RepositoryPickList, RepositoryRow } from "../../src/ui/repository-rows";
import type { RepositoryListing } from "../../src/ui/repository-rows";
import { repositoryRowsStates } from "../../src/ui/repository-rows.states";
import type { RepositoryRowsState } from "../../src/ui/repository-rows.states";
import { probe } from "../probe";

const listingOf = (state: RepositoryRowsState): RepositoryListing => ({
  shown: state.shown ?? [],
  clean: state.clean ?? [],
  unread: state.unread ?? [],
  incomplete: state.incomplete ?? false,
  discoveryFailed: state.discoveryFailed ?? false,
  directories: [],
  active: null,
  onActivate: probe(`${state.id}-activate`),
  onAction: probe(`${state.id}-action`),
  onRetry: probe(`${state.id}-retry`),
  onRetryDiscovery: probe(`${state.id}-retry-discovery`),
});

function Case(props: { state: RepositoryRowsState }) {
  const s = props.state;
  if (s.kind === "list") return <RepositoryPickList testID={s.id} listing={listingOf(s)} />;
  if (s.kind === "end") return <RepositoryListEnd testID={s.id} listing={listingOf(s)} />;
  return s.repository ? (
    <RepositoryRow
      testID={s.id}
      repository={s.repository}
      shownCount={s.shownCount}
      expanded={s.expanded ?? false}
      follows={s.follows ?? false}
      onToggle={probe(`${s.id}-toggle`)}
      onActivate={probe(`${s.id}-activate`)}
      onStageAll={s.stageAll ? probe(`${s.id}-stage-all`) : undefined}
    />
  ) : null;
}

export function RepositoryRowsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {repositoryRowsStates.map((state) => (
        <View testID={`${state.id}-frame`} class="flex-col" style={{ width: state.width, direction: state.direction }}>
          <Case state={state} />
        </View>
      ))}
    </View>
  );
}
