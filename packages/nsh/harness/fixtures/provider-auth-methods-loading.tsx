import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ProviderAuthMethodCards } from "../../src/ui/provider-auth-method-cards";
import { ProviderAuthMethodsLoading } from "../../src/ui/provider-auth-methods-loading";
import { providerAuthMethodsLoadingLocale, providerAuthMethodsLoadingStates } from "../../src/ui/provider-auth-methods-loading.states";
import { probe } from "../probe";

export function ProviderAuthMethodsLoadingFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(providerAuthMethodsLoadingLocale);
  const compareLoaded = host.params.compareLoaded === "true";
  return () => locale() === providerAuthMethodsLoadingLocale && (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {providerAuthMethodsLoadingStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ProviderAuthMethodsLoading testID={id} {...props} />
        </View>
      ))}
      {compareLoaded ? (
        <View testID="provider-auth-methods-loading-loaded-comparison" style={{ width: 440 }}>
          <ProviderAuthMethodCards
            integrationId="opencode-go"
            showApiKey
            keyMethod={{ type: "key" }}
            signInIntegrationId="opencode"
            signInMethods={[]}
            credentials={[]}
            canAdd
            directory={null}
            connectKey={async () => {}}
            onKeySaved={() => {}}
            onSignedIn={() => {}}
          />
        </View>
      ) : null}
    </View>
  );
}
