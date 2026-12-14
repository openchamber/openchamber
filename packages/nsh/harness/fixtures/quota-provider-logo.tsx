import { View } from "nsh";

import packageIcon from "../../reference/react/public/api/guests/quota-logo-fixture/icons/usage.svg";
import { QuotaProviderLogo } from "../../src/ui/quota-provider-logo";
import { quotaProviderLogoStates } from "../../src/ui/quota-provider-logo.states";

export function QuotaProviderLogoFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {quotaProviderLogoStates.map(({ id, width, direction, props, packageIconReady }) => (
        <View testID={`${id}-frame`} class="flex-row items-start" style={{ width, direction }}>
          <View testID={id} class="flex-row items-start">
            <QuotaProviderLogo {...props} iconSrc={packageIconReady ? packageIcon.url : undefined} />
          </View>
        </View>
      ))}
    </View>
  );
}
