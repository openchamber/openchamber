import { host, platform, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { ContextRailTooltipDetails, ContextRing } from "../../src/ui/context-rail-usage";
import { contextRailDetailStates, contextRailRingStates } from "../../src/ui/context-rail-usage.states";
import { probe } from "../probe";

export function ContextRingFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(host.params.locale === "en" ? "en" : "ar");

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      <View class="flex-row">
        {contextRailRingStates.map(({ id, width, direction, props }) => (
          <View testID={`${id}-frame`} class="flex-row items-center" style={{ width, direction }}>
            <ContextRing testID={id} {...props} />
          </View>
        ))}
      </View>
      {contextRailDetailStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ContextRailTooltipDetails
            {...props}
            testID={id}
            contextReading={host.params.noSession === "true" ? undefined : props.contextReading}
          />
        </View>
      ))}
    </View>
  );
}
