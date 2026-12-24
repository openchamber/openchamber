import { View } from "nsh";

import { splitConnectableProviders } from "@/components/sections/providers/connectableProviders";

import { ProviderConnectPicker } from "../../src/ui/provider-connect-picker";
import { providerConnectPickerStates } from "../../src/ui/provider-connect-picker.states";
import { probe } from "../probe";

export function ProviderConnectPickerFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {providerConnectPickerStates.map((state) => (
        <View testID={`${state.id}-frame`} class="@container" style={{ width: state.width, direction: state.direction }}>
          <ProviderConnectPicker
            testID={state.id}
            providers={state.providers}
            loadFailed={state.loadFailed}
            onSelect={(providerId) => probe(`${state.id}:select:${providerId}`)()}
            onSelectCustom={state.custom ? probe(`${state.id}:custom`) : null}
            splitConnectableProviders={splitConnectableProviders}
          />
        </View>
      ))}
    </View>
  );
}
