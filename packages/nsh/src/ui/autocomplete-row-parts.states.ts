export type AutocompleteLoadingRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {};
};

export const autocompleteRowPartsStates: readonly AutocompleteLoadingRowState[] = [
  { id: "autocomplete-row-parts-base", width: 320, direction: "ltr", props: {} },
  { id: "autocomplete-row-parts-narrow", width: 160, direction: "ltr", props: {} },
  { id: "autocomplete-row-parts-rtl", width: 320, direction: "rtl", props: {} },
];

export type AutocompleteRowDetailState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    scope?: 'user' | 'project' | 'opencode' | 'openchamber' | null;
    extension?: string;
    description?: string | null;
  };
};

export const autocompleteRowPartsAutocompleteRowDetailStates: readonly AutocompleteRowDetailState[] = [
  { id: "autocomplete-row-parts-autocomplete-row-detail-base", width: 320, direction: "ltr", props: {"scope":"user","extension":"Example text for the preview","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-scope-project", width: 320, direction: "ltr", props: {"scope":"project","extension":"Example text for the preview","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-scope-opencode", width: 320, direction: "ltr", props: {"scope":"opencode","extension":"Example text for the preview","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-scope-openchamber", width: 320, direction: "ltr", props: {"scope":"openchamber","extension":"Example text for the preview","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-scope-null", width: 320, direction: "ltr", props: {"scope":null,"extension":"Example text for the preview","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-extension-long", width: 320, direction: "ltr", props: {"scope":"user","extension":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-description-long", width: 320, direction: "ltr", props: {"scope":"user","extension":"Example text for the preview","description":"Example text for the preview that runs long enough to wrap or truncate in a narrow frame"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-description-null", width: 320, direction: "ltr", props: {"scope":"user","extension":"Example text for the preview","description":null} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-narrow", width: 160, direction: "ltr", props: {"scope":"user","extension":"Example text for the preview","description":"Example text for the preview"} },
  { id: "autocomplete-row-parts-autocomplete-row-detail-rtl", width: 320, direction: "rtl", props: {"scope":"user","extension":"Example text for the preview","description":"Example text for the preview"} },
];
