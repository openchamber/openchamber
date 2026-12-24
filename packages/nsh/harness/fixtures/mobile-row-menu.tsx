import { host, platform, Text, View } from "nsh";
import { t as localeText } from "nsh/i18n";

import { t } from "../../src/lib/i18n";
import { ContextMenuItem } from "../../src/ui/context-menu";
import { MobileRowMenu } from "../../src/ui/mobile-row-menu";
import {
  mobileRowMenuItems,
  mobileRowMenuLabel,
  mobileRowMenuLongLabel,
  mobileRowMenuStates,
  type MobileRowMenuState,
} from "../../src/ui/mobile-row-menu.states";
import { loadEngineLocale } from "../engine-locale";
import { probe } from "../probe";

function FixtureRow({ state }: { state: MobileRowMenuState }) {
  const { id } = state;
  const label = () => state.longLabel ? localeText(mobileRowMenuLongLabel, { locale: "fr" }) : t(mobileRowMenuLabel);
  return (
    <View testID={`${id}-frame`} style={{ width: state.width, direction: state.direction }}>
      <MobileRowMenu
        testID={id}
        disabled={state.disabled}
        defaultOpen={state.defaultOpen && !host.params.closed}
        menu={state.empty ? null : mobileRowMenuItems.map((item) => (
          <ContextMenuItem
            testID={`${id}-${item.id}`}
            label={t(item.label)}
            accessibilityLabel={t(item.label)}
            disabled={item.disabled}
            onSelect={probe(`${id}-${item.id}`)}
          />
        ))}
      >
        <View
          testID={`${id}-row`}
          role="button"
          accessibilityLabel={label()}
          onPress={probe(`${id}-row`)}
          class="w-full h-11 flex-row items-center rounded-[9px] px-2 text-[13.5px] leading-[20px] hover:bg-interactive-hover focus-visible:bg-interactive-hover active:bg-muted/30"
        >
          <Text class="min-w-0 truncate text-start">{label()}</Text>
        </View>
      </MobileRowMenu>
    </View>
  );
}

export function MobileRowMenuFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void loadEngineLocale("fr");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pb-[100px] text-foreground antialiased">
      {mobileRowMenuStates.map((state) => <FixtureRow state={state} />)}
    </View>
  );
}
