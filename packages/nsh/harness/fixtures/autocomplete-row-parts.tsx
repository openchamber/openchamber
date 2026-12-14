import { View } from "nsh";

import { AutocompleteLoadingRow, AutocompleteRowDetail } from "../../src/ui/autocomplete-row-parts";
import { autocompleteRowPartsStates, autocompleteRowPartsAutocompleteRowDetailStates } from "../../src/ui/autocomplete-row-parts.states";

export function AutocompleteLoadingRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {autocompleteRowPartsStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center">
            <AutocompleteLoadingRow {...props} />
          </View>
        </View>
      ))}
      {autocompleteRowPartsAutocompleteRowDetailStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <View testID={id} class="flex-row items-center">
            <AutocompleteRowDetail {...props} />
          </View>
        </View>
      ))}
    </View>
  );
}
