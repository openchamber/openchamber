import { host, platform, signal, View } from "nsh";

import { t } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { Icon } from "../../src/ui/icon";
import { KnowledgeSearchBar } from "../../src/ui/knowledge-search-bar";
import {
  knowledgeSearchBarNothingFound,
  knowledgeSearchBarStates,
  type KnowledgeSearchBarState,
} from "../../src/ui/knowledge-search-bar.states";
import { probe } from "../probe";

function SearchCase({ state }: { state: KnowledgeSearchBarState }) {
  const { id, width, direction } = state;
  const query = signal(state.query);
  const open = signal(state.initiallyOpen !== false);
  const focusRequest = signal(0);
  const placeholder = () => state.placeholder ?? t("rightSidebar.contextNotesTodo.search.placeholderInProject", { project: state.project });

  return (
    <View testID={`${id}-frame`} class="flex-row items-center min-h-[38px]" style={{ width, direction }}>
      {open() ? (
        <KnowledgeSearchBar
          testID={id}
          query={query()}
          placeholder={placeholder()}
          nothingFound={knowledgeSearchBarNothingFound(query())}
          focusRequest={focusRequest()}
          onQueryChange={(next) => {
            probe(`${id}:query:${next}`)();
            query.set(next);
          }}
          onClose={() => {
            probe(`${id}:close`)();
            query.set("");
            open.set(false);
          }}
        />
      ) : (
        <Button
          testID={`${id}-open`}
          size="icon"
          variant="ghost"
          accessibilityLabel={placeholder()}
          onPress={() => {
            probe(`${id}:open`)();
            focusRequest.set(focusRequest() + 1);
            open.set(true);
          }}
        >
          <Icon name="search" />
        </Button>
      )}
    </View>
  );
}

export function KnowledgeSearchBarFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const selected = host.params.case;
  const states = selected ? knowledgeSearchBarStates.filter(({ id }) => id === selected) : knowledgeSearchBarStates;
  return (
    <View testID="fixture" class="self-start items-start gap-9 bg-background px-4 pt-4 pb-12 text-foreground antialiased">
      {states.map((state) => <SearchCase state={state} />)}
    </View>
  );
}
