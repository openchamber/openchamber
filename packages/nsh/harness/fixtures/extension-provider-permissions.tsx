import { cleanup, host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import { locale } from "../../src/lib/i18n";
import french from "../../src/lib/i18n/catalogs/fr.json";
import { ExtensionProviderPermissions } from "../../src/ui/extension-provider-permissions";
import { extensionProviderPermissionsStates } from "../../src/ui/extension-provider-permissions.states";
import { probe } from "../probe";

export function ExtensionProviderPermissionsFixture() {
  const previous = locale();
  addTranslations({ fr: french });
  setLocale("fr");
  cleanup(() => setLocale(previous));
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {extensionProviderPermissionsStates.map(({ id, width, direction, props }) => (
        <View testID={id} class="gap-3" style={{ width, direction, minHeight: 1 }}>
          <ExtensionProviderPermissions {...props} testID={id} />
        </View>
      ))}
    </View>
  );
}
