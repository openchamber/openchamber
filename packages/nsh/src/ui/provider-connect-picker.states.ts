import type { ConnectableProvider } from "@/components/sections/providers/connectableProviders";

export type ProviderConnectPickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  providers: ConnectableProvider[] | null;
  loadFailed: boolean;
  custom: boolean;
};

const ALL: ConnectableProvider[] = [
  { id: "anthropic", name: "Anthropic" },
  { id: "deepseek", name: "DeepSeek" },
  { id: "github-copilot", name: "GitHub Copilot" },
  { id: "google", name: "Google" },
  { id: "groq", name: "Groq" },
  { id: "mistral", name: "Mistral" },
  { id: "openai", name: "OpenAI" },
  { id: "opencode-go", name: "OpenCode Go" },
  { id: "openrouter", name: "OpenRouter" },
  { id: "together", name: "Together AI" },
  { id: "xai", name: "xAI" },
];

const POPULAR_ONLY: ConnectableProvider[] = [
  { id: "openai", name: "OpenAI" },
  { id: "anthropic", name: "Anthropic" },
];

export const providerConnectPickerStates: readonly ProviderConnectPickerState[] = [
  { id: "provider-connect-picker-loading", width: 640, direction: "ltr", providers: null, loadFailed: false, custom: true },
  { id: "provider-connect-picker-load-failed", width: 640, direction: "ltr", providers: null, loadFailed: true, custom: true },
  { id: "provider-connect-picker-catalog", width: 640, direction: "ltr", providers: ALL, loadFailed: false, custom: true },
  { id: "provider-connect-picker-wide", width: 820, direction: "ltr", providers: ALL, loadFailed: false, custom: true },
  { id: "provider-connect-picker-popular-only", width: 640, direction: "ltr", providers: POPULAR_ONLY, loadFailed: false, custom: false },
  { id: "provider-connect-picker-narrow", width: 320, direction: "ltr", providers: ALL, loadFailed: false, custom: true },
  { id: "provider-connect-picker-rtl", width: 640, direction: "rtl", providers: ALL, loadFailed: false, custom: true },
];
