import { host, platform, View } from "nsh";

import { ProviderAuthMethodCards } from "../../src/ui/provider-auth-method-cards";
import { providerAuthMethodCardsStates } from "../../src/ui/provider-auth-method-cards.states";
import { probe } from "../probe";

export function ProviderAuthMethodCardsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {providerAuthMethodCardsStates.map((state) => (
        <View testID={`${state.id}-frame`} style={{ width: state.width, direction: state.direction }}>
          <ProviderAuthMethodCards
            testID={state.id}
            integrationId="anthropic"
            showApiKey={state.showApiKey}
            keyMethod={{ type: "key", label: "API key" }}
            signInIntegrationId="anthropic"
            signInMethods={state.signInMethods}
            credentials={state.credentials}
            accounts={
              state.withAccounts
                ? {
                    activeId: state.activeId,
                    unusedIds: new Set(),
                    busyId: null,
                    canSwitch: true,
                    showActive: true,
                    onActivate: (account) => probe(`${state.id}:activate:${account.id}`)(),
                    onRename: (account, label) => probe(`${state.id}:rename:${account.id}:${label}`)(),
                    onRemove: (account) => probe(`${state.id}:remove:${account.id}`)(),
                  }
                : undefined
            }
            inUseWithoutCredential={state.inUseWithoutCredential}
            canAdd={state.canAdd}
            directory="/Users/demo/projects/openchamber"
            connectKey={async () => probe(`${state.id}:connectKey`)()}
            onKeySaved={probe(`${state.id}:keySaved`)}
            onSignedIn={probe(`${state.id}:signedIn`)}
          />
        </View>
      ))}
    </View>
  );
}
