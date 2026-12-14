import type { ConnectableProvider } from "./canonical-provider-picker";

export const canonicalProviderPickerProviders = [
  { id: "anthropic", name: "Anthropic" },
  { id: "openai", name: "OpenAI" },
  { id: "openrouter", name: "OpenRouter" },
  { id: "google-vertex-anthropic", name: "Google Vertex AI with Anthropic models through a regional endpoint" },
] satisfies ConnectableProvider[];

export const canonicalProviderPickerManyProviders = Array.from({ length: 320 }, (_, index) => {
  const suffix = String(index).padStart(3, "0");
  return { id: `p${suffix}`, name: `Provider ${suffix}` };
}) satisfies ConnectableProvider[];

export const canonicalProviderPickerRtlProviders = [
  { id: "openrouter", name: "OpenRouter" },
  { id: "mashriq", name: "مزوّد النماذج الإقليمي" },
] satisfies ConnectableProvider[];

export type CanonicalProviderPickerState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  value: string;
  providers: readonly ConnectableProvider[];
  loading: boolean;
  disabled: boolean;
};

export const canonicalProviderPickerStates: readonly CanonicalProviderPickerState[] = [
  { id: "canonical-provider-picker-none", width: 320, direction: "ltr", value: "", providers: canonicalProviderPickerProviders, loading: false, disabled: false },
  { id: "canonical-provider-picker-selected", width: 320, direction: "ltr", value: "anthropic", providers: canonicalProviderPickerProviders, loading: false, disabled: false },
  { id: "canonical-provider-picker-unknown", width: 320, direction: "ltr", value: "my-gateway", providers: canonicalProviderPickerProviders, loading: false, disabled: false },
  { id: "canonical-provider-picker-unlisted", width: 320, direction: "ltr", value: "command-code", providers: [], loading: false, disabled: false },
  { id: "canonical-provider-picker-long", width: 320, direction: "ltr", value: "google-vertex-anthropic", providers: canonicalProviderPickerProviders, loading: false, disabled: false },
  { id: "canonical-provider-picker-loading", width: 320, direction: "ltr", value: "", providers: [], loading: true, disabled: false },
  { id: "canonical-provider-picker-empty", width: 320, direction: "ltr", value: "", providers: [], loading: false, disabled: false },
  { id: "canonical-provider-picker-disabled", width: 320, direction: "ltr", value: "openai", providers: canonicalProviderPickerProviders, loading: false, disabled: true },
  { id: "canonical-provider-picker-narrow", width: 160, direction: "ltr", value: "google-vertex-anthropic", providers: canonicalProviderPickerProviders, loading: false, disabled: false },
  { id: "canonical-provider-picker-rtl", width: 320, direction: "rtl", value: "mashriq", providers: canonicalProviderPickerRtlProviders, loading: false, disabled: false },
  { id: "canonical-provider-picker-many", width: 320, direction: "ltr", value: "", providers: canonicalProviderPickerManyProviders, loading: false, disabled: false },
];
