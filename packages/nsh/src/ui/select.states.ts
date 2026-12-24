export type SelectOption = { value: string; title: string; disabled?: boolean; group?: string; rowText?: string; separated?: boolean };

export const selectOptions: SelectOption[] = [
  { value: "anthropic", title: "Anthropic", group: "Cloud" },
  { value: "openai", title: "OpenAI", group: "Cloud" },
  { value: "google", title: "Google", group: "Cloud", disabled: true },
  { value: "ollama", title: "Ollama", group: "On this machine" },
  { value: "lmstudio", title: "LM Studio", group: "On this machine" },
];

export type SelectState = {
  id: string;
  value?: string;
  placeholder?: string;
  disabled?: boolean;
  invalid?: boolean;
  open?: boolean;
  label: string;
};

export const selectStates: SelectState[] = [
  { id: "select-value", value: "openai", label: "Provider" },
  { id: "select-placeholder", placeholder: "Choose a provider", label: "Provider, empty" },
  { id: "select-disabled", value: "anthropic", disabled: true, label: "Provider, disabled" },
  { id: "select-invalid", value: "ollama", invalid: true, label: "Provider, invalid" },
  { id: "select-open", value: "anthropic", open: true, label: "Provider, open" },
];
