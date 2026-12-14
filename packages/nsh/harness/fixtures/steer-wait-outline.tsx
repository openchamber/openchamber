import { host, platform, Text, View } from "nsh";
import { addTranslations, t } from "nsh/i18n";

import arabic from "../../src/lib/i18n/catalogs/ar.json";
import { SteerWaitOutline } from "../../src/ui/steer-wait-outline";
import { steerWaitOutlineStates, steerWaitTranslationKey } from "../../src/ui/steer-wait-outline.states";
import { probe } from "../probe";

export function SteerWaitOutlineFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ ar: { [steerWaitTranslationKey]: arabic[steerWaitTranslationKey] } });
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {steerWaitOutlineStates.map(({ id, direction, box, collapsed, message, translation }) => (
        <View
          testID={`${id}-frame`}
          class={collapsed ? "relative border border-transparent" : "relative border border-transparent bg-chat-user-message-bg px-5 py-3"}
          style={{
            width: collapsed ? 2 : box.width,
            height: collapsed ? 2 : box.height,
            direction,
            borderTopLeftRadius: box.topLeft,
            borderTopRightRadius: box.topRight,
            borderBottomRightRadius: box.bottomRight,
            borderBottomLeftRadius: box.bottomLeft,
          }}
        >
          <SteerWaitOutline testID={id} roundedBox={box} />
          {message || translation ? (
            <Text testID={`${id}-message`} class="text-[14px] leading-[20px] text-start">
              {translation ? t(translation, { locale: "ar" }) : message}
            </Text>
          ) : null}
        </View>
      ))}
    </View>
  );
}
