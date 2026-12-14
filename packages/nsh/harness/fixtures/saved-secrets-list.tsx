import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { SavedSecretsList } from "../../src/ui/saved-secrets-list";
import { savedSecretsListLocale, savedSecretsListStates } from "../../src/ui/saved-secrets-list.states";
import { probe } from "../probe";

export function SavedSecretsListFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(savedSecretsListLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === savedSecretsListLocale && savedSecretsListStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SavedSecretsList testID={id} {...props} onRemove={(name) => probe(`${id}:remove:${name}`)()} />
        </View>
      ))}
    </View>
  );
}
