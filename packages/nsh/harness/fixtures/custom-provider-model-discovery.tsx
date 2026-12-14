import { View } from "nsh";

import { CustomProviderModelDiscovery } from "../../src/ui/custom-provider-model-discovery";
import { customProviderModelDiscoveryStates } from "../../src/ui/custom-provider-model-discovery.states";
import { probe } from "../probe";

export function CustomProviderModelDiscoveryFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {customProviderModelDiscoveryStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <CustomProviderModelDiscovery
            testID={state.id}
            models={state.models}
            existingIds={new Set(state.existingIds)}
            onAdd={(models) => probe(`${state.id}:add:${models.map((entry) => entry.id).join(",")}`)()}
            onCancel={probe(`${state.id}:cancel`)}
          />
        </View>
      ))}
    </View>
  );
}
