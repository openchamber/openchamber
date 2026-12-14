import type { Label } from "@/lib/source-control/types";

export type ReferenceFilterFixtureGroup = {
  label: string;
  value: string;
  options: { value: string; label: string }[];
  taken: boolean;
  searchable?: boolean;
};

export type ReferenceFilterFixtureLabels =
  | { kind: "provider"; directory: string | null; applied: string[] }
  | { kind: "labels"; choices: Label[]; applied: string[] };

export type ReferenceFilterPanelState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  title: string;
  summary: string;
  appearance: "full" | "icon";
  mobile?: boolean;
  ariaLabel?: string;
  triggerTitle?: string;
  groups: ReferenceFilterFixtureGroup[];
  labelSection?: ReferenceFilterFixtureLabels;
  clearAll?: boolean;
  provider?: "loading" | "ready" | "empty" | "error" | "unsupported";
};

const stateGroup = (value: string, taken = false): ReferenceFilterFixtureGroup => ({
  label: "State",
  value,
  taken,
  options: [
    { value: "open", label: "Open" },
    { value: "closed", label: "Closed" },
    { value: "all", label: "All" },
  ],
});

const savedGroup: ReferenceFilterFixtureGroup = {
  label: "Saved filters",
  value: "",
  taken: false,
  searchable: true,
  options: [
    { value: "", label: "All" },
    ...Array.from({ length: 40 }, (_, index) => ({ value: `f-${index + 1}`, label: `Queue ${index + 1}` })),
  ],
};

export const referenceFilterLabelChoices: Label[] = [
  { name: "bug", color: "d73a4a" },
  { name: "enhancement", color: "#a2eeef" },
  { name: "documentation", color: "0075ca" },
  { name: "good first issue" },
];
export const referenceFilterLabelError = "Repository labels are temporarily unavailable";

const savedOnlyAll = { ...savedGroup, options: savedGroup.options.slice(0, 1) };
const savedExact = {
  ...savedGroup,
  options: [
    { value: "", label: "All" },
    { value: "f-1", label: "Plain queue" },
    { value: " f-1 ", label: "Spaced queue" },
  ],
};

const localLabels: ReferenceFilterFixtureLabels = {
  kind: "labels", choices: referenceFilterLabelChoices, applied: ["bug", "wontfix"],
};
const limitLabels: ReferenceFilterFixtureLabels = {
  kind: "labels",
  choices: referenceFilterLabelChoices,
  applied: ["bug", ...Array.from({ length: 19 }, (_, index) => `applied-${index + 1}`)],
};
const providerStates = (["loading", "ready", "empty", "error", "unsupported"] as const).flatMap((provider) =>
  [false, true].map((mobile): ReferenceFilterPanelState => ({
    id: `filter-provider-${provider}${mobile ? "-mobile" : ""}`,
    width: 320,
    direction: "ltr",
    title: "Filters",
    summary: "",
    appearance: "full",
    mobile,
    groups: [stateGroup("all")],
    labelSection: {
      kind: "provider",
      directory: `/fixture/reference-filters/${provider}`,
      applied: provider === "ready" || provider === "error" ? ["wontfix"] : [],
    },
    provider,
  })),
);

export const referenceFilterPanelStates: readonly ReferenceFilterPanelState[] = [
  { id: "filter-full", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "full", groups: [stateGroup("all")], clearAll: true },
  { id: "filter-full-active", width: 320, direction: "ltr", title: "Filters", summary: "Open", appearance: "full", groups: [stateGroup("open")], clearAll: true },
  { id: "filter-icon", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "icon", groups: [stateGroup("all")] },
  { id: "filter-icon-active", width: 320, direction: "ltr", title: "Filters", summary: "Closed", appearance: "icon", groups: [stateGroup("closed")], clearAll: true },
  { id: "filter-taken", width: 320, direction: "ltr", title: "Filters", summary: "Open", appearance: "full", groups: [stateGroup("open", true)] },
  {
    id: "filter-labels",
    width: 320,
    direction: "ltr",
    title: "Filters",
    summary: "Open · bug",
    appearance: "full",
    groups: [stateGroup("open")],
    labelSection: localLabels,
    clearAll: true,
  },
  { id: "filter-saved", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "full", groups: [savedGroup, stateGroup("all")] },
  { id: "filter-saved-empty", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "full", groups: [savedOnlyAll] },
  { id: "filter-saved-exact", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "full", groups: [savedExact] },
  { id: "filter-saved-empty-mobile", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "full", mobile: true, groups: [savedOnlyAll] },
  {
    id: "filter-provider",
    width: 320,
    direction: "ltr",
    title: "Filters",
    summary: "",
    appearance: "full",
    groups: [stateGroup("all")],
    labelSection: { kind: "provider", directory: null, applied: [] },
  },
  {
    id: "filter-long",
    width: 160,
    direction: "ltr",
    title: "Фільтри",
    summary: "Відкриті · документація · гарне перше завдання",
    appearance: "full",
    groups: [stateGroup("open")],
  },
  { id: "filter-rtl", width: 320, direction: "rtl", title: "عوامل التصفية", summary: "مفتوحة", appearance: "full", groups: [stateGroup("open")] },
  { id: "filter-mobile", width: 320, direction: "ltr", title: "Filters", summary: "Open", appearance: "full", mobile: true, groups: [stateGroup("open"), { ...savedGroup, value: "f-1" }], clearAll: true },
  { id: "filter-mobile-icon", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "icon", mobile: true, groups: [stateGroup("all", true)], ariaLabel: "Reference filters", triggerTitle: "Filter references" },
  { id: "filter-labels-mobile", width: 320, direction: "ltr", title: "Filters", summary: "Open · bug", appearance: "full", mobile: true, groups: [], labelSection: localLabels },
  { id: "filter-labels-empty", width: 320, direction: "ltr", title: "Filters", summary: "", appearance: "full", groups: [], labelSection: { kind: "labels", choices: [], applied: [] } },
  { id: "filter-labels-limit", width: 320, direction: "ltr", title: "Filters", summary: "bug", appearance: "icon", groups: [], labelSection: limitLabels },
  { id: "filter-labels-limit-mobile", width: 320, direction: "ltr", title: "Filters", summary: "bug", appearance: "icon", mobile: true, groups: [], labelSection: limitLabels },
  ...providerStates,
];

export const referenceFilterPanelColumns = [0, 10, 20].map((start) => referenceFilterPanelStates.slice(start, start + 10));
