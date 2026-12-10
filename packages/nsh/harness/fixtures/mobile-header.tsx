import { Text, View } from "nsh";

import { Icon } from "../../src/ui/icon";
import { MOBILE_HEADER_BUTTON_CLASS, MOBILE_HEADER_CLASS, MOBILE_HEADER_TITLE_CLASS } from "../../src/ui/mobile-header/mobile-header";
import { probe } from "../probe";

export function MobileHeaderFixture() {
  return (
    <View testID="fixture" class="self-start w-[390px] p-4 bg-background antialiased">
      <View testID="header" class={MOBILE_HEADER_CLASS}>
        <View testID="header-back" role="button" accessibilityLabel="Back" onPress={probe("back")} class={MOBILE_HEADER_BUTTON_CLASS}>
          <Icon name="arrow-left-s" class="size-5 rtl:-scale-x-100" />
        </View>
        <Text testID="header-title" class={`${MOBILE_HEADER_TITLE_CLASS} min-w-0 flex-1 truncate`}>Session title</Text>
        <View testID="header-more" role="button" accessibilityLabel="More" onPress={probe("more")} class={MOBILE_HEADER_BUTTON_CLASS}>
          <Icon name="more-2" class="size-5" />
        </View>
      </View>
    </View>
  );
}
