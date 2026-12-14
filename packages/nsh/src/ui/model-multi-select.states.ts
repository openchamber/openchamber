import type { ModelSelectionWithId } from "./model-multi-select";

export const modelMultiSelectProviders = [
  {
    id: "anthropic",
    name: "Anthropic",
    models: [
      { id: "claude-sonnet", name: "Claude Sonnet", variants: [{ id: "high" }, { id: "max" }] },
      { id: "claude-haiku", name: "Claude Haiku" },
    ],
  },
  {
    id: "openai",
    name: "OpenAI",
    models: [{ id: "gpt-mini", name: "GPT Mini", variants: [{ id: "low" }, { id: "high" }] }],
  },
];

const sonnet = (instanceId: string): ModelSelectionWithId => ({ providerID: "anthropic", modelID: "claude-sonnet", displayName: "Claude Sonnet", instanceId });

export type ModelMultiSelectState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    selectedModels: ModelSelectionWithId[];
    minModels?: number;
    maxModels?: number;
    addButtonLabel?: string;
    addButtonAriaLabel?: string;
    addButtonTooltip?: string;
    showChips?: boolean;
    dropdownSide?: "top" | "bottom";
  };
};

const chips: ModelSelectionWithId[] = [
  sonnet("a"),
  sonnet("b"),
  { providerID: "openai", modelID: "gpt-mini", displayName: "GPT Mini", variant: "high", instanceId: "c" },
  { providerID: "anthropic", modelID: "claude-haiku", displayName: "Claude Haiku", instanceId: "d" },
];

export const modelMultiSelectStates: readonly ModelMultiSelectState[] = [
  { id: "model-multi-select-empty", width: 420, direction: "ltr", props: { selectedModels: [], minModels: 2, maxModels: 4, dropdownSide: "bottom" } },
  { id: "model-multi-select-min-only", width: 420, direction: "ltr", props: { selectedModels: [], minModels: 1 } },
  { id: "model-multi-select-chips", width: 420, direction: "ltr", props: { selectedModels: chips, minModels: 2, maxModels: 5 } },
  { id: "model-multi-select-full", width: 420, direction: "ltr", props: { selectedModels: chips.slice(0, 2), maxModels: 2 } },
  { id: "model-multi-select-single", width: 420, direction: "ltr", props: { selectedModels: [chips[2]], maxModels: 1, addButtonLabel: "Change model", addButtonAriaLabel: "Change the model" } },
  { id: "model-multi-select-tooltip", width: 420, direction: "ltr", props: { selectedModels: [], addButtonTooltip: "Add a model to compare" } },
  { id: "model-multi-select-no-chips", width: 420, direction: "ltr", props: { selectedModels: chips.slice(0, 1), showChips: false } },
  {
    id: "model-multi-select-long",
    width: 420,
    direction: "ltr",
    props: { selectedModels: [{ providerID: "custom-gateway", modelID: "a-very-long-model-identifier-for-a-fine-tuned-checkpoint", instanceId: "e" }] },
  },
  { id: "model-multi-select-narrow", width: 180, direction: "ltr", props: { selectedModels: chips.slice(0, 3), minModels: 4, maxModels: 6 } },
  { id: "model-multi-select-rtl", width: 420, direction: "rtl", props: { selectedModels: chips.slice(2, 4), minModels: 3 } },
];
