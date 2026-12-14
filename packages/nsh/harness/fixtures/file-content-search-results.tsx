import { View } from "nsh";

import { FileContentSearchResults } from "../../src/ui/file-content-search-results";
import { fileContentSearchResultsStates, fixtureMatchKey } from "../../src/ui/file-content-search-results.states";
import { probe } from "../probe";

export function FileContentSearchResultsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {fileContentSearchResultsStates.map(({ id, width, direction, state, activeMatchKey }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} role="list" class="w-full flex-col">
            <FileContentSearchResults
              testID={id}
              state={state}
              activeMatchKey={activeMatchKey}
              fileContentMatchKey={fixtureMatchKey}
              onOpen={(match, options) => probe(`${id}:open:${match.relativePath}:${match.line}${options?.pin ? ":pin" : ""}`)()}
            />
          </View>
        </View>
      ))}
    </View>
  );
}
