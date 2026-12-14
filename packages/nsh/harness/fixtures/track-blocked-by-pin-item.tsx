import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import dictionary from "../../src/lib/i18n/catalogs/uk.json";
import { t } from "../../src/lib/i18n";
import { DropdownMenu, DropdownMenuItem } from "../../src/ui/dropdown-menu/dropdown-menu";
import { DropdownTrigger } from "../../src/ui/dropdown-trigger/dropdown-trigger";
import { TrackBlockedByPinItem } from "../../src/ui/track-blocked-by-pin-item";
import { trackBlockedByPinItemFixtureLocale, trackBlockedByPinItemStates } from "../../src/ui/track-blocked-by-pin-item.states";
import { probe } from "../probe";

function KeyboardMenu() {
  return (
    <DropdownMenu defaultOpen trigger={<DropdownTrigger label={t("sessions.sidebar.session.menu.label")} />}>
      <DropdownMenuItem label={t("sessions.sidebar.session.menu.rename")} onSelect={probe("keyboard-before")} />
      <TrackBlockedByPinItem
        testID="track-blocked-by-pin-item-keyboard-row"
        Item={(itemProps) => <DropdownMenuItem {...itemProps} onSelect={probe("keyboard-blocked")} />}
        touch={false}
      />
      <DropdownMenuItem label={t("sessions.sidebar.session.menu.copyId")} onSelect={probe("keyboard-after")} />
    </DropdownMenu>
  );
}

export function TrackBlockedByPinItemFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ [trackBlockedByPinItemFixtureLocale]: dictionary });
  setLocale(trackBlockedByPinItemFixtureLocale);
  if (host.params.keyboard === "true") return <KeyboardMenu />;
  return (
    <View testID="fixture" class="w-[640px] self-start items-start gap-3 bg-background p-4 text-surface-elevated-foreground antialiased">
      {trackBlockedByPinItemStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <TrackBlockedByPinItem
            testID={id}
            Item={(itemProps) => <DropdownMenuItem {...itemProps} onSelect={probe(`select:${id}`)} />}
            {...props}
          />
        </View>
      ))}
    </View>
  );
}
