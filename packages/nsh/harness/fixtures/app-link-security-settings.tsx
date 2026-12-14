import { host, platform, View } from "nsh";

import { useAppLinkTrustStore } from "@/stores/appLinkTrustStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { AppLinkSecuritySettings } from "../../src/ui/app-link-security-settings";
import { appLinkSecuritySettingsCase } from "../../src/ui/app-link-security-settings.states";
import type { AppLinkSecuritySettingsFixtureCase } from "../../src/ui/app-link-security-settings.states";
import { probe } from "../probe";

function Fixture({ fixtureCase }: { fixtureCase: AppLinkSecuritySettingsFixtureCase }) {
  const state = appLinkSecuritySettingsCase(fixtureCase);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const { removeTrustedScheme } = useAppLinkTrustStore.getState();
  useAppLinkTrustStore.persist.setOptions({ name: "app-link-security-settings-fixture" });
  useAppLinkTrustStore.setState({
    trustedSchemes: [...state.trustedSchemes],
    removeTrustedScheme: (scheme) => {
      probe(`remove:${scheme}`)();
      removeTrustedScheme(scheme);
    },
  });
  if (locale() !== state.locale) void showLocale(state.locale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {locale() === state.locale ? state.frames.map(({ id, width, direction }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <AppLinkSecuritySettings testID={id} />
        </View>
      )) : null}
    </View>
  );
}

export function AppLinkSecuritySettingsFixture() {
  return <Fixture fixtureCase="populated" />;
}

export function AppLinkSecuritySettingsEmptyFixture() {
  return <Fixture fixtureCase="empty" />;
}

export function AppLinkSecuritySettingsTranslatedFixture() {
  return <Fixture fixtureCase="translated" />;
}
