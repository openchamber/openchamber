import { signal, View } from "nsh";

import { BrowserAddressSuggestions } from "../../src/ui/browser-address-suggestions";
import { addressAnchorHeight, addressFrameHeight, browserAddressSuggestionsStates } from "../../src/ui/browser-address-suggestions.states";
import type { BrowserAddressSuggestionsState } from "../../src/ui/browser-address-suggestions.states";
import { probe } from "../probe";

function AddressFrame({ state }: { state: BrowserAddressSuggestionsState }) {
  const { id, width, direction, props } = state;
  const entries = signal(props.entries);
  const activeIndex = signal(props.activeIndex);
  return (
    <View testID={`${id}-frame`} style={{ width, height: addressFrameHeight(state), direction }}>
      <View class="relative" style={{ height: addressAnchorHeight }}>
        <BrowserAddressSuggestions
          testID={id}
          entries={entries()}
          activeIndex={activeIndex()}
          onSelect={(url) => {
            probe(`${id}:onSelect:${url}`)();
            entries.set([]);
            activeIndex.set(-1);
          }}
          onForget={(url) => {
            probe(`${id}:onForget:${url}`)();
            entries.set(entries().filter((entry) => entry.url !== url));
          }}
          onHighlight={(index) => {
            probe(`${id}:onHighlight:${index}`)();
            activeIndex.set(index);
          }}
        />
      </View>
    </View>
  );
}

export function BrowserAddressSuggestionsFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pe-24 text-foreground">
      {browserAddressSuggestionsStates.map((state) => (
        <AddressFrame state={state} />
      ))}
    </View>
  );
}
