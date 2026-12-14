import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { AboutUpdateBanners } from "../../src/ui/about-update-banners";
import { aboutUpdateBannersStates, describeOfferedVersion } from "../../src/ui/about-update-banners.states";
import { probe } from "../probe";

export function AboutUpdateBannersFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  addTranslations({ fr: french });
  setLocale("fr");

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {aboutUpdateBannersStates.map(({ id, width, direction, props: { main, remoteHost, appDownload } }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <AboutUpdateBanners
            testID={id}
            main={main && { ...main, onUpdate: probe(`${id}-main-action`) }}
            remoteHost={remoteHost && { ...remoteHost, onUpdate: probe(`${id}-remote-action`) }}
            appDownload={appDownload}
            describeVersion={describeOfferedVersion}
            openExternalUrl={host.params.nativeDownload ? undefined : (url) => {
              probe(`${id}-download-action`)();
              probe(`${id}-download-action:${url}`)();
            }}
          />
        </View>
      ))}
    </View>
  );
}
