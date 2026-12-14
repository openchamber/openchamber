export const MACHINE_PROVIDER_LABELS_ID = "machine-provider-labels";
export const MACHINE_PROVIDER_ID = "local-llm";

export const machineProviderLabelsResponse = {
  name: "Local LLM",
  models: [
    { id: "qwen3-coder", name: "Qwen3 Coder", removable: true, enabled: true },
    { id: "llama-4-scout-with-a-long-model-identifier", name: "Llama 4 Scout", removable: true, enabled: true },
  ],
  limits: { "qwen3-coder": { context: 131072, output: 8192 }, "llama-4-scout-with-a-long-model-identifier": {} },
  path: "~/.config/opencode/opencode.json",
  writable: true,
  supportsHeader: true,
  supportsEndpoint: false,
  version: "v3",
};

export type MachineProviderLabelsResponse = {
  name: string;
  models: { id: string; name: string; removable?: boolean; enabled: boolean }[];
  limits?: Record<string, { context?: number; output?: number }>;
  path?: string;
  writable?: boolean;
  supportsHeader?: boolean;
  supportsEndpoint?: boolean;
  version: string;
};

export type MachineProviderLabelsState = {
  id: string;
  providerId: string;
  width: number;
  direction: "ltr" | "rtl";
  response: MachineProviderLabelsResponse | null;
};

export const machineProviderLabelsStates: readonly MachineProviderLabelsState[] = [
  { id: MACHINE_PROVIDER_LABELS_ID, providerId: MACHINE_PROVIDER_ID, width: 640, direction: "ltr", response: machineProviderLabelsResponse },
  {
    id: "machine-provider-labels-read-only",
    providerId: "shared-llm",
    width: 640,
    direction: "ltr",
    response: {
      name: "Shared LLM",
      models: [{ id: "mistral-small", name: "Mistral Small", enabled: true }],
      limits: { "mistral-small": { context: 32768 } },
      writable: false,
      supportsHeader: false,
      version: "v1",
    },
  },
  { id: "machine-provider-labels-load-failed", providerId: "missing-llm", width: 640, direction: "ltr", response: null },
  {
    id: "machine-provider-labels-rtl",
    providerId: "rtl-llm",
    width: 420,
    direction: "rtl",
    response: { name: "نموذج محلي", models: [{ id: "phi-4", name: "Phi 4", removable: true, enabled: true }], version: "v2" },
  },
];

export const machineProviderLabelsResponseFor = (providerId: string): MachineProviderLabelsResponse | null =>
  machineProviderLabelsStates.find((state) => state.providerId === providerId)?.response ?? null;

export const machineProviderLabelsInputIds = (state: MachineProviderLabelsState): string[] => {
  const response = state.response;
  if (!response) return [];
  return [
    "name",
    ...(response.supportsHeader ? ["header-name", "header-value"] : []),
    ...response.models.flatMap(({ id }) => [`model-${id}`, ...(response.limits ? [`model-${id}-context`, `model-${id}-output`] : [])]),
  ];
};

export const machineProviderLabelsButtonIds = (state: MachineProviderLabelsState): string[] => [
  ...(state.response ? [...state.response.models.filter((model) => model.removable).map(({ id }) => `model-${id}-remove`), "add-model"] : []),
  "save",
  "cancel",
];
