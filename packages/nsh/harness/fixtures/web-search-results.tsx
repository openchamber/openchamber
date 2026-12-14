import { View } from "nsh";

import { WebSearchResults } from "../../src/ui/web-search-results";
import { webSearchResultsStates } from "../../src/ui/web-search-results.states";

export function WebSearchResultsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {webSearchResultsStates.map(({ id, width, direction, output, providerId, providerName }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WebSearchResults testID={id} output={output} providerId={providerId} providerName={providerName} />
        </View>
      ))}
    </View>
  );
}
