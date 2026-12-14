import type { ModelFieldErrors, ModelRow } from "@/components/sections/providers/custom-provider-form";

export type CustomProviderModelRowState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  model: ModelRow;
  errors?: ModelFieldErrors;
  expanded: boolean;
  removable: boolean;
};

const model = (row: string, fields: Partial<ModelRow>): ModelRow => ({
  row,
  id: "",
  name: "",
  contextWindow: "",
  maxOutputTokens: "",
  inputCapabilities: ["text"],
  outputCapabilities: ["text"],
  tools: true,
  capabilitiesKnown: { tools: false, input: false, output: false },
  variants: "",
  inputPrice: "",
  outputPrice: "",
  cacheReadPrice: "",
  cacheWritePrice: "",
  savedPrices: null,
  ...fields,
});

const QWEN = model("qwen", {
  id: "qwen3-coder-480b",
  name: "Qwen3 Coder 480B",
  contextWindow: "262144",
  maxOutputTokens: "65536",
  inputCapabilities: ["text", "image", "pdf"],
  inputPrice: "0.45",
  outputPrice: "1.8",
  variants: "low, medium, high",
  metadataSource: "models.dev",
});

const LLAMA = model("llama", { id: "llama-3.3-70b", contextWindow: "131072", tools: false, metadataSource: "provider-api" });

const IMAGE = model("image", {
  id: "flux-pro",
  name: "FLUX Pro image generation with the extended prompt length and the highest output resolution",
  type: "image",
  outputCapabilities: ["image"],
  tools: false,
});

export const customProviderModelRowStates: readonly CustomProviderModelRowState[] = [
  { id: "model-row-collapsed", width: 480, direction: "ltr", model: QWEN, expanded: false, removable: true },
  { id: "model-row-untitled", width: 480, direction: "ltr", model: model("empty", {}), expanded: false, removable: false },
  { id: "model-row-tools-off", width: 480, direction: "ltr", model: LLAMA, expanded: false, removable: true },
  { id: "model-row-long", width: 480, direction: "ltr", model: IMAGE, expanded: false, removable: true },
  { id: "model-row-expanded", width: 480, direction: "ltr", model: QWEN, expanded: true, removable: true },
  {
    id: "model-row-errors",
    width: 480,
    direction: "ltr",
    model: model("broken", { id: "", name: "Broken", contextWindow: "lots", inputPrice: "-1" }),
    errors: { id: "Enter a model ID.", contextWindow: "Enter a whole number above zero.", inputPrice: "Enter a price of zero or more." },
    expanded: true,
    removable: true,
  },
  { id: "model-row-wide", width: 720, direction: "ltr", model: LLAMA, expanded: true, removable: false },
  { id: "model-row-narrow", width: 200, direction: "ltr", model: QWEN, expanded: false, removable: true },
  { id: "model-row-rtl", width: 480, direction: "rtl", model: IMAGE, expanded: true, removable: true },
];
