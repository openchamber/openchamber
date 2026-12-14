import { host, platform, View } from "nsh";

import { setLocale } from "../../src/lib/i18n";
import { WindowLayout } from "../../src/ui/window-layout";
import { windowLayoutStates } from "../../src/ui/window-layout.states";
import { probe } from "../probe";

type State = typeof windowLayoutStates[number];

function fixture(state: State) {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  if (state.rtl) void setLocale("ar");
  return (
    <View testID="fixture" class="h-full self-start" style={{ width: state.width, direction: state.rtl ? "rtl" : "ltr" }}>
      <WindowLayout
        contextWindow={state.context}
        contextLayout={{ testID: "context-layout" }}
        mainLayout={{ testID: "main-layout" }}
        subscribeTrackerItemRequests={() => {
          probe("subscribe-tracker")();
          return probe("unsubscribe-tracker");
        }}
      />
    </View>
  );
}

export function WindowLayoutFixture() {
  return fixture(windowLayoutStates[0]);
}

export const windowLayoutVariants = windowLayoutStates.slice(1).map((state) => (
  [`window-layout-${state.id}`, () => fixture(state)] as const
));
