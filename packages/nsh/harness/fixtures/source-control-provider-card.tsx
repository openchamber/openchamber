import { View } from "nsh";

import { bridgeRuntimeAPIs } from "../../src/state/runtime-apis-bridge";
import { SourceControlProviderCard } from "../../src/ui/source-control-provider-card";
import { fixtureProviderSettings as settings } from "../../src/ui/source-control-provider-card.states";
import { acmeFixtureDescriptor, sourceControlProviderCardStates } from "../../src/ui/source-control-provider-card.states";

export function SourceControlProviderCardFixture() {
  bridgeRuntimeAPIs();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {sourceControlProviderCardStates.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SourceControlProviderCard testID={id} descriptor={acmeFixtureDescriptor} identities={[]} sourceControlProviderSettings={settings} />
        </View>
      ))}
    </View>
  );
}
