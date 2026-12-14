export type GuestModelPickerState = {
  id: string;
  direction: "ltr" | "rtl";
  directory: string | null;
  loadFailed: boolean;
  ready: boolean;
};

export const GUEST_MODEL_PICKER_FRAME = { width: 800, height: 640 };
export const GUEST_MODEL_PICKER_GUEST = "workflow";
export const GUEST_MODEL_PICKER_CURRENT = { providerID: "openai", modelID: "gpt" };

const catalogModel = (providerID: string, modelID: string, name: string) => ({
  id: modelID, modelID, providerID, name, capabilities: { tools: true, input: ["text"], output: ["text"] }, variants: [], time: { released: 0 },
  cost: [{ input: 0, output: 0, cache: { read: 0, write: 0 } }], status: "active" as const, enabled: true, limit: { context: 0, output: 0 },
});

export const guestModelPickerProviders = [
  { id: "anthropic", name: "Anthropic", activation: "enabled" as const, package: "anthropic", models: [catalogModel("anthropic", "claude", "Claude")] },
  { id: "openai", name: "OpenAI", activation: "enabled" as const, package: "openai", models: [catalogModel("openai", "gpt", "GPT")] },
];

const READY: GuestModelPickerState = { id: "guest-picker-ready", direction: "ltr", directory: null, loadFailed: false, ready: true };

export const guestModelPickerStates: readonly GuestModelPickerState[] = [
  READY,
  { id: "guest-picker-loading", direction: "ltr", directory: "/another/project", loadFailed: false, ready: false },
  { id: "guest-picker-unavailable", direction: "ltr", directory: "/another/project", loadFailed: true, ready: false },
  { id: "guest-picker-rtl", direction: "rtl", directory: null, loadFailed: false, ready: true },
];

export const guestModelPickerStateOf = (id: string | null | undefined): GuestModelPickerState => (
  guestModelPickerStates.find((state) => state.id === id) ?? READY
);
