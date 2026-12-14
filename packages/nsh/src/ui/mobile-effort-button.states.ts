import { AUTO_MODEL_ID, AUTO_PROVIDER_ID } from "@/lib/routing/autoModel";
import type { ConfigStore } from "@/stores/config/types";

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  className?: string;
};

type ModelState = {
  model?: "auto" | "no-variants";
  currentVariant?: string;
  override?: string | null;
};

const unit = "mobile-effort-button";
const longVariant = "Extended reasoning with additional verification";
const variants = ["low", "high", "max", longVariant, "8000", "default"];

type MobileEffortButtonState = {
  locale: "en" | "ar";
  frames: readonly Frame[];
  store: ModelState;
  accessibleName: string | null;
};

function state(
  name: string,
  store: ModelState,
  accessibleName: string | null,
  frame: Partial<Omit<Frame, "id">> = {},
  locale: MobileEffortButtonState["locale"] = "en",
): MobileEffortButtonState {
  return { locale, frames: [{ id: `${unit}-${name}`, width: 320, direction: "ltr", ...frame }], store, accessibleName };
}

export const mobileEffortButtonDefaultState: MobileEffortButtonState = {
  locale: "en",
  frames: [
    { id: `${unit}-base`, width: 320, direction: "ltr" },
    { id: `${unit}-narrow`, width: 120, direction: "ltr" },
    { id: `${unit}-rtl`, width: 320, direction: "rtl" },
  ],
  store: {},
  accessibleName: "Thinking: Default",
};

export const mobileEffortButtonStates = [
  mobileEffortButtonDefaultState,
  state("inherited", { currentVariant: "low" }, "Thinking: Low"),
  state("override", { currentVariant: "low", override: "high" }, "Thinking: High"),
  state("max", { override: "max" }, "Thinking: Max"),
  state("long", { override: longVariant }, `Thinking: ${longVariant}`, { width: 160 }),
  state("numeric", { override: "8000" }, "Thinking: 8000"),
  state("named-default", { override: "default" }, "Thinking: Default"),
  state("explicit-default", { currentVariant: "high", override: null }, "Thinking: Default"),
  state("translated", {}, "التفكير: الافتراضي", { direction: "rtl" }, "ar"),
  state("class-override", {}, "Thinking: Default", { className: "h-8" }),
  state("auto", { model: "auto" }, null),
  state("no-variants", { model: "no-variants" }, null),
] as const;

export const mobileEffortButtonStandaloneStates = mobileEffortButtonStates.slice(1);

export function getMobileEffortButtonState(id: string): MobileEffortButtonState {
  return mobileEffortButtonStandaloneStates.find(({ frames }) => frames[0].id === id) ?? mobileEffortButtonDefaultState;
}

export function mobileEffortButtonStoreState({ model, currentVariant, override }: ModelState) {
  const providerId = model === "auto" ? AUTO_PROVIDER_ID : "fixture-provider";
  const modelId = model === "auto" ? AUTO_MODEL_ID : "fixture-model";
  return {
    currentProviderId: providerId,
    currentModelId: modelId,
    currentVariant,
    currentVariantSelection: { inherited: currentVariant, override },
    providers: [{
      id: providerId,
      name: providerId,
      package: providerId,
      activation: "enabled",
      models: [{
        id: `${providerId}/${modelId}`,
        modelID: modelId,
        providerID: providerId,
        name: modelId,
        capabilities: { tools: true, input: ["text"], output: ["text"] },
        variants: model === "no-variants" ? [] : variants.map((id) => ({ id })),
        time: { released: 0 },
        cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }],
        status: "active",
        enabled: true,
        limit: { context: 0, output: 0 },
      }],
    }],
  } satisfies Pick<ConfigStore, "currentProviderId" | "currentModelId" | "currentVariant" | "currentVariantSelection" | "providers">;
}
