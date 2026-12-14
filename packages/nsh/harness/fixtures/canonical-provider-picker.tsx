import { host, View } from "nsh";

import { CanonicalProviderPicker } from "../../src/ui/canonical-provider-picker";
import { canonicalProviderPickerStates } from "../../src/ui/canonical-provider-picker.states";
import { probe } from "../probe";

export function CanonicalProviderPickerFixture() {
  const isMobile = host.params.mobile === "1";
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {canonicalProviderPickerStates.map(({ id, width, direction, value, providers, loading, disabled }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <CanonicalProviderPicker
            testID={id}
            value={value}
            providers={providers}
            loading={loading}
            disabled={disabled}
            isMobile={isMobile}
            onSelect={(providerID) => probe(`${id}:onSelect:${providerID}`)()}
          />
        </View>
      ))}
    </View>
  );
}
