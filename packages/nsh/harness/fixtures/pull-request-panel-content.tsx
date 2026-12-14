import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { PullRequestPanelContent } from "../../src/ui/pull-request-panel-content";
import {
  pullRequestPanelContentFrameHeight,
  pullRequestPanelContentLocale,
  pullRequestPanelContentRows,
} from "../../src/ui/pull-request-panel-content.states";
import { probe } from "../probe";

export function PullRequestPanelContentFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(pullRequestPanelContentLocale);
  return () => locale() === pullRequestPanelContentLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={{ direction: "ltr" }}>
      {pullRequestPanelContentRows.map((row) => (
        <View class="flex-row gap-3">
          {row.map(({ id, width, direction, props }) => (
            <View testID={id} style={{ width, height: pullRequestPanelContentFrameHeight, direction }}>
              <PullRequestPanelContent directory={props.directory} folderGone={props.folderGone} />
            </View>
          ))}
        </View>
      ))}
    </View>
  ) : null;
}
