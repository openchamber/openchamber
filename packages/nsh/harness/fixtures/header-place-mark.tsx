import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import uk from "../../src/lib/i18n/catalogs/uk.json";
import { HeaderPlaceMark } from "../../src/ui/header-place-mark";
import { headerPlaceMarkStates } from "../../src/ui/header-place-mark.states";
import { probe } from "../probe";

export function HeaderPlaceMarkFixture() {
  addTranslations({ uk });
  setLocale("uk");
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {headerPlaceMarkStates.map(({ id, width, direction, props }) => (
        <View testID={id} class="flex-row items-center gap-1.5 text-base leading-6 font-normal" style={{ width, direction }}>
          <HeaderPlaceMark {...props} testID={id} />
        </View>
      ))}
    </View>
  );
}
