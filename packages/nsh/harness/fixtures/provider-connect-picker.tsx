import { View } from "nsh";

import type { ConnectableProvider } from "@/components/sections/providers/connectableProviders";

import { ProviderConnectPicker, type ProviderConnectPickerProps } from "../../src/ui/provider-connect-picker";
import { providerConnectPickerStates } from "../../src/ui/provider-connect-picker.states";
import { probe } from "../probe";

const POPULAR = [
  { id: "openai", noteKey: "settings.providers.connect.note.openai", recommended: true },
  { id: "opencode-go", noteKey: "settings.providers.connect.note.opencodeGo", recommended: true },
  { id: "openrouter", noteKey: "settings.providers.connect.note.openrouter", recommended: true },
  { id: "anthropic", noteKey: "settings.providers.connect.note.anthropic", recommended: false },
  { id: "github-copilot", noteKey: "settings.providers.connect.note.githubCopilot", recommended: false },
  { id: "google", noteKey: "settings.providers.connect.note.google", recommended: false },
  { id: "vercel", noteKey: "settings.providers.connect.note.vercel", recommended: false },
] as const;
const POPULAR_IDS = new Set<string>(POPULAR.map((provider) => provider.id));

const split: NonNullable<ProviderConnectPickerProps["splitConnectableProviders"]> = (providers: readonly ConnectableProvider[]) => {
  const byId = new Map(providers.map((provider) => [provider.id, provider]));
  return {
    popular: POPULAR.flatMap((popular) => {
      const provider = byId.get(popular.id);
      return provider ? [{ ...provider, ...popular }] : [];
    }),
    others: providers.filter((provider) => !POPULAR_IDS.has(provider.id)),
  };
};

export function ProviderConnectPickerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {providerConnectPickerStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProviderConnectPicker
            testID={state.id}
            providers={state.providers}
            loadFailed={state.loadFailed}
            onSelect={(providerId) => probe(`${state.id}:select:${providerId}`)()}
            onSelectCustom={state.custom ? probe(`${state.id}:custom`) : null}
            splitConnectableProviders={split}
          />
        </View>
      ))}
    </View>
  );
}
