import { View } from "nsh";

import { useConfigStore } from "@/stores/useConfigStore";

import { CompatibleKeyProviderField, SttKeyProviderField } from "../../src/ui/key-provider-field";
import { KEY_PROVIDER_FIXTURE, keyProviderFieldStates } from "../../src/ui/key-provider-field.states";
import { probe } from "../probe";

export function KeyProviderFieldFixture() {
  useConfigStore.setState({
    openaiCompatibleKeyProvider: undefined,
    sttKeyProvider: undefined,
    voiceApiKeys: { openai: false, openaiCompatible: KEY_PROVIDER_FIXTURE.compatibleTyped, stt: KEY_PROVIDER_FIXTURE.sttTyped },
  });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {keyProviderFieldStates.map(({ id, width, direction, field, props }) => {
        const keyProviders = { providers: [], failed: true, settled: true, refresh: probe(`${id}:refresh`), runtimeKey: "local" };
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            {field === "compatible" ? (
              <CompatibleKeyProviderField testID={id} {...props} keyProviders={keyProviders} />
            ) : (
              <SttKeyProviderField testID={id} {...props} keyProviders={keyProviders} />
            )}
          </View>
        );
      })}
    </View>
  );
}
