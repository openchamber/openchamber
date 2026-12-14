import { host, platform, View } from "nsh";

import { useUIStore } from "@/stores/useUIStore";

import { locale, showLocale } from "../../src/lib/i18n";
import { SessionReviewHintRow } from "../../src/ui/session-review-hint-row";
import { sessionReviewHintRowLocale, sessionReviewHintRowStates } from "../../src/ui/session-review-hint-row.states";
import { probe } from "../probe";

export function SessionReviewHintRowFixture() {
  void showLocale(sessionReviewHintRowLocale);
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  useUIStore.setState({
    sessionReviewOfferEnabled: host.params.reviewOfferEnabled !== "false",
    sessionDoneHintEnabled: host.params.doneHintEnabled !== "false",
    openContextSurface: (directory, mode) => probe(`open:${directory}:${mode}`)(),
  });

  return () => locale() === sessionReviewHintRowLocale ? (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 pt-16 text-foreground antialiased">
      {sessionReviewHintRowStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <SessionReviewHintRow
            testID={id}
            {...props}
            onAIReview={probe(`review:${id}`)}
            requestWalkthroughTarget={(directory, target) => probe(`target:${directory}:${JSON.stringify(target)}`)()}
          />
        </View>
      ))}
    </View>
  ) : null;
}
