import { host, platform, Text, token, View } from "nsh";

import { locale, showLocale, t } from "../../src/lib/i18n";
import { MobileProjectIcon } from "../../src/ui/mobile-project-icon";
import { mobileProjectIconStates } from "../../src/ui/mobile-project-icon.states";
import { probe } from "../probe";

export function MobileProjectIconFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {mobileProjectIconStates.map(({ id, width, direction, props, iconColorToken, projectLabel }) => (
        <View testID={`${id}-frame`} class="flex-row items-center gap-2" style={{ width, direction }}>
          <MobileProjectIcon testID={id} {...props} iconColor={iconColorToken ? token(iconColorToken) : props.iconColor} />
          {projectLabel && locale() === "ar" ? (
            <Text testID={`${id}-label`} class="text-start text-[14px] leading-[20px]">
              {t("mobile.sessions.newChatCta", { project: projectLabel })}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}
