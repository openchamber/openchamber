import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ChangeRequestDiffUnavailable } from "../../src/ui/change-request-diff-unavailable";
import {
  changeRequestDiffUnavailableFixtureWidth,
  changeRequestDiffUnavailableLocale,
  changeRequestDiffUnavailableStates,
} from "../../src/ui/change-request-diff-unavailable.states";
import { probe } from "../probe";

export function ChangeRequestDiffUnavailableFixture() {
  const language = host.params.locale === "en" ? "en" : changeRequestDiffUnavailableLocale;
  void showLocale(language);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return () => locale() === language ? (
    <View
      testID="fixture"
      class="self-start flex-row flex-wrap items-start gap-3 bg-background p-4 text-foreground"
      style={{ width: changeRequestDiffUnavailableFixtureWidth }}
    >
      {changeRequestDiffUnavailableStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <ChangeRequestDiffUnavailable testID={id} {...props} />
        </View>
      ))}
    </View>
  ) : null;
}
