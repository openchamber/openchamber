import { View } from "nsh";

import { ReferenceBrowserList, ReferenceBrowserSearch, ReferenceBrowserTabs } from "../../src/ui/reference-browser";
import { referenceBrowserStates, referenceBrowserView } from "../../src/ui/reference-browser.states";
import { probe } from "../probe";

export function ReferenceBrowserFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {referenceBrowserStates.map((state) => {
        const browser = referenceBrowserView({
          ...state.patch,
          setQuery: (query) => probe(`query:${state.id}:${query}`)(),
          selectRepositoryKind: (kind) => probe(`kind:${state.id}:${kind}`)(),
        });
        return (
          <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
            {state.part === "tabs" ? (
              <ReferenceBrowserTabs testID={state.id} browser={browser} />
            ) : state.part === "search" ? (
              <ReferenceBrowserSearch testID={state.id} browser={browser} onKeyDown={({ key }) => probe(`key:${state.id}:${key}`)()} />
            ) : (
              <View testID={state.id}>
                <ReferenceBrowserList
                  testID={state.id}
                  browser={{ ...browser, list: { ...browser.list, retry: probe(`retry:${state.id}`), loadMore: probe(`loadMore:${state.id}`) } }}
                  label="References"
                  multiselectable={false}
                  onOpenSettings={probe(`settings:${state.id}`)}
                />
              </View>
            )}
          </View>
        );
      })}
    </View>
  );
}
