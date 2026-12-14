import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { TrackerSessionComments } from "../../src/ui/tracker-session-comments";
import { trackerSessionCommentsFixtureAPI, trackerSessionCommentsStates } from "../../src/ui/tracker-session-comments.states";
import { probe } from "../probe";

export function TrackerSessionCommentsFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale("fr");
  return () => locale() === "fr" ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {trackerSessionCommentsStates.map((state) => {
        const { id, width, direction, props } = state;
        const record = (event: string) => probe(`${id}:${event}`)();
        const trackers = trackerSessionCommentsFixtureAPI(state, record);
        return (
          <View testID={`${id}-frame`} style={{ width, direction }}>
            <TrackerSessionComments
              {...props}
              testID={id}
              trackers={trackers}
              reportSettingsSaveState={(status) => record(`save:${status}`)}
            />
          </View>
        );
      })}
    </View>
  ) : null;
}
