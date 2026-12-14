import type { Fields } from "@/components/sections/providers/machine-model-fields";

type MachineModelFieldsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: Fields;
};

export const machineModelFixtureLocale = "fr";
export const machineModelPriceIDs = ["inputPrice", "outputPrice", "cacheRead", "cacheWrite"] as const;

export const machineModelFieldsStates: readonly MachineModelFieldsState[] = [
  { id: "machine-model-fields-base", width: 308, direction: "ltr", value: {} },
  {
    id: "machine-model-fields-configured",
    width: 308,
    direction: "ltr",
    value: {
      tools: false,
      type: "image",
      input: ["text", "image", "pdf"],
      output: ["audio", "video"],
      inputPrice: 0.125,
      outputPrice: 2,
      cacheRead: 0,
      cacheWrite: 0.075,
      variants: ["low", "high"],
    },
  },
  {
    id: "machine-model-fields-narrow",
    width: 160,
    direction: "ltr",
    value: { type: "chat", tools: true, input: [], output: [], inputPrice: null, outputPrice: null, cacheRead: null, cacheWrite: null, variants: [] },
  },
  {
    id: "machine-model-fields-rtl",
    width: 308,
    direction: "rtl",
    value: {
      input: ["image", "audio"],
      output: ["image", "pdf"],
      inputPrice: -0.5,
      variants: ["تفكير", "raisonnement-approfondi-pour-les-documents-très-longs", "high"],
    },
  },
];
