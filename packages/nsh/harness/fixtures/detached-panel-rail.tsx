import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { DetachedPanelRail } from "../../src/ui/detached-panel-rail";
import { detachedPanelRailFrame, detachedPanelRailLocale, detachedPanelRailStates } from "../../src/ui/detached-panel-rail.states";
import { probe } from "../probe";

export function DetachedPanelRailFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(detachedPanelRailLocale);
  const withOwner = host.params.noWindowOwner !== "true";
  const { top, start, end, bottom, gap } = detachedPanelRailFrame;
  return () => locale() === detachedPanelRailLocale ? (
    <View
      testID="fixture"
      class="self-start items-start bg-background text-foreground"
      style={{ gap, paddingTop: top, paddingLeft: start, paddingRight: end, paddingBottom: bottom }}
    >
      {detachedPanelRailStates.map(({ id, width, height, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height, direction }}>
          <DetachedPanelRail
            testID={id}
            {...props}
            showContextPanelWindow={withOwner ? probe(`${id}-show`) : undefined}
            bringContextPanelBack={withOwner ? probe(`${id}-return`) : undefined}
          />
        </View>
      ))}
    </View>
  ) : null;
}
