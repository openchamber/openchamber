export type ModelPickerFixtureModel = { id: string; name: string; limit?: { context?: number } };

export type ModelPickerFixtureProvider = { id: string; name: string; models: ModelPickerFixtureModel[] };

export type ModelPickerFixtureRef = { providerID: string; modelID: string };

export type ModelPickerListState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale: "en" | "uk";
  props: {
    providers: ModelPickerFixtureProvider[];
    favorites: ModelPickerFixtureRef[];
    recents: ModelPickerFixtureRef[];
    searchQuery: string;
    selected: ModelPickerFixtureRef | null;
    leading?: boolean;
    leadingAction?: boolean;
    includeNotSelected?: boolean;
    providersStartCollapsed?: boolean;
    disabled?: boolean;
    counts?: Record<string, number>;
    favoriteToggle?: boolean;
    searchAction?: "icon" | "label";
    showKeyboardHints?: boolean;
    sheetCaptions?: boolean;
    stickyHeaders?: boolean;
    sectionRail?: boolean;
    hidden?: ModelPickerFixtureRef[];
    allowedProviderIds?: string[];
    space?: { allowed: string[]; noResults: string | null; giveAccess: string | null };
    tooltipsEnabled?: boolean;
  };
};

export const MODEL_PICKER_LABELS = {
  searchPlaceholder: "Search models",
  list: "Models",
  noResults: "No models found",
  favorites: "Favorites",
  recent: "Recent",
  keyboardHint: "↑↓ navigate · Enter select · Esc close",
  notSelected: "Not selected",
  favorite: "Add to favorites",
  unfavorite: "Remove from favorites",
  provider: "Provider",
  capabilities: "Capabilities",
  capabilityToolCalling: "Tool calling",
  capabilityReasoning: "Reasoning",
  input: "Input",
  output: "Output",
  costPerMillion: "Cost per 1M",
};

export const MODEL_PICKER_LABELS_UK = {
  ...MODEL_PICKER_LABELS,
  searchPlaceholder: "Пошук моделей",
  list: "Моделі",
  noResults: "Моделей не знайдено",
  favorites: "Обрані",
  recent: "Нещодавні",
  keyboardHint: "↑↓ перехід · Enter вибір · Esc закрити",
  notSelected: "Не вибрано",
};

export const MODEL_PICKER_LEADING = { providerID: "openchamber-auto", modelID: "auto", model: { id: "auto", name: "Auto" } };

export const MODEL_PICKER_LEADING_ACTION = "Browse all models";

export const MODEL_PICKER_SEARCH_ACTION = "Refresh";

const PROVIDERS: ModelPickerFixtureProvider[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    models: [
      { id: "claude-sonnet", name: "Claude Sonnet", limit: { context: 200000 } },
      { id: "claude-haiku", name: "Claude Haiku", limit: { context: 200000 } },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    models: [
      { id: "gpt-6", name: "GPT 6", limit: { context: 400000 } },
      { id: "gpt-6-mini", name: "GPT 6 Mini", limit: { context: 128000 } },
      { id: "o-research", name: "O Research" },
    ],
  },
];

const LONG_PROVIDERS: ModelPickerFixtureProvider[] = [
  {
    id: "labcloud",
    name: "Lab Cloud Inference Platform With A Very Long Name",
    models: [{ id: "ds-flash", name: "DeepSeek V4.1 Flash Experimental Preview Long", limit: { context: 1000000 } }],
  },
  ...PROVIDERS,
];

const FAVORITES: ModelPickerFixtureRef[] = [{ providerID: "openai", modelID: "gpt-6" }, { providerID: "anthropic", modelID: "claude-sonnet" }];

const RECENTS: ModelPickerFixtureRef[] = [{ providerID: "anthropic", modelID: "claude-haiku" }];

const base = { providers: PROVIDERS, favorites: FAVORITES, recents: RECENTS, searchQuery: "", selected: { providerID: "openai", modelID: "gpt-6-mini" } };

export const modelPickerListStates: readonly ModelPickerListState[] = [
  { id: "model-picker-list-base", width: 380, direction: "ltr", locale: "en", props: base },
  {
    id: "model-picker-list-card",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, favorites: [], recents: [], selected: { providerID: "anthropic", modelID: "claude-haiku" }, tooltipsEnabled: true },
  },
  { id: "model-picker-list-search", width: 380, direction: "ltr", locale: "en", props: { ...base, searchQuery: "gpt" } },
  { id: "model-picker-list-empty", width: 380, direction: "ltr", locale: "en", props: { ...base, searchQuery: "zzzz" } },
  {
    id: "model-picker-list-leading",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, favorites: [], recents: [], leading: true, leadingAction: true, selected: null, counts: { "openai:gpt-6": 2 } },
  },
  {
    id: "model-picker-list-not-selected",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, favorites: [], recents: [], includeNotSelected: true, selected: null, showKeyboardHints: false },
  },
  {
    id: "model-picker-list-collapsed",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, providersStartCollapsed: true, selected: { providerID: "anthropic", modelID: "claude-haiku" } },
  },
  { id: "model-picker-list-disabled", width: 380, direction: "ltr", locale: "en", props: { ...base, favorites: [], recents: [], disabled: true } },
  {
    id: "model-picker-list-favorites",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, recents: [], favoriteToggle: true, searchAction: "icon", stickyHeaders: false },
  },
  {
    id: "model-picker-list-filtered",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, favorites: [], recents: [], hidden: [{ providerID: "openai", modelID: "o-research" }], allowedProviderIds: ["openai"], searchAction: "label", sheetCaptions: true },
  },
  {
    id: "model-picker-list-space",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, leading: true, space: { allowed: ["anthropic"], noResults: null, giveAccess: "Grant access" } },
  },
  {
    id: "model-picker-list-space-empty",
    width: 380,
    direction: "ltr",
    locale: "en",
    props: { ...base, space: { allowed: [], noResults: "This space has no access to any model", giveAccess: "Grant access" } },
  },
  { id: "model-picker-list-rail", width: 420, direction: "ltr", locale: "en", props: { ...base, sectionRail: true } },
  {
    id: "model-picker-list-long",
    width: 280,
    direction: "ltr",
    locale: "en",
    props: { ...base, providers: LONG_PROVIDERS, favorites: [{ providerID: "labcloud", modelID: "ds-flash" }], recents: [], counts: { "labcloud:ds-flash": 12 } },
  },
  { id: "model-picker-list-uk", width: 380, direction: "ltr", locale: "uk", props: { ...base, favorites: [], recents: [] } },
  { id: "model-picker-list-rtl", width: 380, direction: "rtl", locale: "en", props: { ...base, favoriteToggle: true } },
];
