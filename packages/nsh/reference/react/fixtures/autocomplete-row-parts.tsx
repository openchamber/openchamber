import { AutocompleteLoadingRow, AutocompleteRowDetail } from "@/components/chat/composer/ui/AutocompleteRowParts";
import { I18nProvider } from "@/lib/i18n";

import { autocompleteRowPartsStates, autocompleteRowPartsAutocompleteRowDetailStates } from "../../../src/ui/autocomplete-row-parts.states";

export function AutocompleteLoadingRowFixture() {
  return (
    <I18nProvider>
      <div style={{ display: "flex", flexDirection: "column", alignItems: "flex-start", gap: 12, padding: 16 }}>
        {autocompleteRowPartsStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <AutocompleteLoadingRow {...props} />
            </div>
          </div>
        ))}
        {autocompleteRowPartsAutocompleteRowDetailStates.map(({ id, width, direction, props }) => (
          <div key={id} dir={direction} data-testid={`${id}-frame`} style={{ width }}>
            <div data-testid={id} style={{ display: "flex", alignItems: "center", gap: 0 }}>
              <AutocompleteRowDetail {...props} />
            </div>
          </div>
        ))}
      </div>
    </I18nProvider>
  );
}
