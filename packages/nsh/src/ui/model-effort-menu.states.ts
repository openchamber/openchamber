import type { ProviderWithModelList } from "@/stores/config/types";

import type { ModelEffortMenuProps } from "./model-effort-menu";

type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  locale?: "ar";
  props: Omit<ModelEffortMenuProps, "onChange" | "testID">;
};

const providerID = "fixture-provider";
const common = { providerID, modelID: "fixture-model", variant: undefined };
const longVariant = "Extra high reasoning with an extended thinking budget";
const arabicVariant = "تفكير موسع بميزانية إضافية";

const model = (id: string, variants: string[]): ProviderWithModelList["models"][number] => ({
  id,
  modelID: id,
  providerID,
  name: id,
  capabilities: { tools: true, input: ["text"], output: ["text"] },
  variants: variants.map((variant) => ({ id: variant })),
  time: { released: 0 },
  cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
  status: "active",
  enabled: true,
  limit: { context: 0, output: 0 },
});

export const effortMenuProviders: ProviderWithModelList[] = [{
  id: providerID,
  name: providerID,
  activation: "enabled",
  package: providerID,
  models: [
    model(common.modelID, ["low", "high"]),
    model("no-variants", []),
    model("long-variant", [longVariant]),
    model("arabic-variant", [arabicVariant]),
  ],
}];

export const modelEffortMenuStates: readonly State[] = [
  { id: "model-effort-menu-inline", width: 240, direction: "ltr", props: common },
  { id: "model-effort-menu-selected", width: 240, direction: "ltr", props: { ...common, variant: "high" } },
  { id: "model-effort-menu-trigger", width: 240, direction: "ltr", props: { ...common, appearance: "trigger" } },
  { id: "model-effort-menu-disabled-inline", width: 240, direction: "ltr", props: { ...common, disabled: true } },
  { id: "model-effort-menu-disabled", width: 240, direction: "ltr", props: { ...common, appearance: "trigger", variant: "high", disabled: true } },
  { id: "model-effort-menu-empty", width: 240, direction: "ltr", props: { ...common, modelID: "no-variants" } },
  { id: "model-effort-menu-missing", width: 240, direction: "ltr", props: { ...common, providerID: "unknown-provider" } },
  { id: "model-effort-menu-missing-model", width: 240, direction: "ltr", props: { ...common, modelID: "unknown-model" } },
  { id: "model-effort-menu-stale", width: 240, direction: "ltr", props: { ...common, variant: "medium" } },
  { id: "model-effort-menu-tooltip", width: 240, direction: "ltr", props: { ...common, tooltip: "Override the model's thinking effort" } },
  { id: "model-effort-menu-narrow", width: 128, direction: "ltr", props: { ...common, appearance: "trigger", modelID: "long-variant", variant: longVariant } },
  { id: "model-effort-menu-rtl", width: 240, direction: "rtl", locale: "ar", props: { ...common, appearance: "trigger", modelID: "arabic-variant", variant: arabicVariant } },
  { id: "model-effort-menu-open", width: 240, direction: "ltr", props: { ...common, appearance: "trigger", variant: "high", defaultOpen: true } },
];

export function effortMenuHasTrigger(state: State) {
  return !["model-effort-menu-empty", "model-effort-menu-missing", "model-effort-menu-missing-model"].includes(state.id);
}

export function effortMenuFixtureStates(state: string | undefined) {
  const selected = modelEffortMenuStates.find(({ id }) => id === state);
  return selected ? [selected] : modelEffortMenuStates;
}
