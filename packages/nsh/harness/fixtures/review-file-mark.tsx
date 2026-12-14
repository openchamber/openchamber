import { host, platform, View } from "nsh";

import { locale, showLocale } from "../../src/lib/i18n";
import { ReviewFileMark } from "../../src/ui/review-file-mark";
import { reviewFileMarkStates } from "../../src/ui/review-file-mark.states";
import { probe } from "../probe";

export function ReviewFileMarkFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale("ar");
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased" style={{ direction: "ltr" }}>
      {locale() === "ar" ? reviewFileMarkStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} class="min-h-4 flex-row items-center" style={{ width, direction }}>
          <ReviewFileMark testID={id} {...props} />
        </View>
      )) : null}
    </View>
  );
}
