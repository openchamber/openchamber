export type ModelSelectorFixtureKind = "ready" | "loading" | "unavailable" | "mobile";

export type ModelSelectorState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  withVariantChange?: boolean;
  props: {
    providerId: string;
    modelId: string;
    variant?: string | null;
    placeholder?: string;
    compact?: boolean;
    disabled?: boolean;
    triggerTooltip?: string;
    offerAuto?: boolean;
  };
};

export type ModelSelectorFixtureModel = { id: string; name: string; variants?: Record<string, { id?: string }> };

export type ModelSelectorFixtureProvider = { id: string; name: string; models: ModelSelectorFixtureModel[] };

export const modelSelectorProviders: readonly ModelSelectorFixtureProvider[] = [
  {
    id: "anthropic",
    name: "Anthropic",
    models: [
      { id: "claude-sonnet", name: "Claude Sonnet" },
      { id: "claude-opus", name: "Claude Opus", variants: { low: {}, high: {}, max: {} } },
      { id: "claude-long", name: "Claude Sonnet with a model name long enough to truncate inside the trigger" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    models: [{ id: "gpt-5", name: "GPT-5", variants: { minimal: {}, medium: {} } }],
  },
];

export const modelSelectorStates: readonly ModelSelectorState[] = [
  { id: "model-selector-base", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-sonnet" } },
  { id: "model-selector-variant", width: 360, direction: "ltr", withVariantChange: true, props: { providerId: "anthropic", modelId: "claude-opus", variant: "high" } },
  { id: "model-selector-variant-default", width: 360, direction: "ltr", withVariantChange: true, props: { providerId: "openai", modelId: "gpt-5", variant: null } },
  { id: "model-selector-variant-info", width: 360, direction: "ltr", withVariantChange: true, props: { providerId: "openai", modelId: "gpt-5", variant: "minimal" } },
  { id: "model-selector-variant-compact", width: 360, direction: "ltr", withVariantChange: true, props: { providerId: "anthropic", modelId: "claude-opus", variant: "max", compact: true } },
  { id: "model-selector-not-selected", width: 360, direction: "ltr", props: { providerId: "", modelId: "" } },
  { id: "model-selector-placeholder", width: 360, direction: "ltr", props: { providerId: "", modelId: "", placeholder: "Inherit from the session" } },
  { id: "model-selector-auto", width: 360, direction: "ltr", props: { providerId: "openchamber", modelId: "auto", offerAuto: true } },
  { id: "model-selector-compact", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-sonnet", compact: true } },
  { id: "model-selector-disabled", width: 360, direction: "ltr", withVariantChange: true, props: { providerId: "anthropic", modelId: "claude-opus", variant: "low", disabled: true } },
  { id: "model-selector-tooltip", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-sonnet", triggerTooltip: "Model for this agent" } },
  { id: "model-selector-unknown-model", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-retired-2024" } },
  { id: "model-selector-long", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-long" } },
  { id: "model-selector-narrow", width: 160, direction: "ltr", withVariantChange: true, props: { providerId: "anthropic", modelId: "claude-opus", variant: "high" } },
  { id: "model-selector-rtl", width: 360, direction: "rtl", withVariantChange: true, props: { providerId: "anthropic", modelId: "claude-opus", variant: "high" } },
];

export const modelSelectorPendingStates: readonly ModelSelectorState[] = [
  { id: "model-selector-pending", width: 360, direction: "ltr", props: { providerId: "", modelId: "" } },
  { id: "model-selector-pending-compact", width: 360, direction: "ltr", props: { providerId: "", modelId: "", compact: true } },
  { id: "model-selector-pending-selected", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-sonnet" } },
];

export const modelSelectorMobileStates: readonly ModelSelectorState[] = [
  { id: "model-selector-mobile", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-sonnet" } },
  { id: "model-selector-mobile-not-selected", width: 360, direction: "ltr", props: { providerId: "", modelId: "" } },
  { id: "model-selector-mobile-auto", width: 360, direction: "ltr", props: { providerId: "openchamber", modelId: "auto" } },
  { id: "model-selector-mobile-disabled", width: 360, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-sonnet", disabled: true } },
  { id: "model-selector-mobile-long", width: 200, direction: "ltr", props: { providerId: "anthropic", modelId: "claude-long" } },
];

export const modelSelectorStatesOf = {
  ready: modelSelectorStates,
  loading: modelSelectorPendingStates,
  unavailable: modelSelectorPendingStates,
  mobile: modelSelectorMobileStates,
} satisfies Record<ModelSelectorFixtureKind, readonly ModelSelectorState[]>;
