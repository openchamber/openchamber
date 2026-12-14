import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import italian from "../../src/lib/i18n/catalogs/it.json";
import { WalkthroughStages } from "../../src/ui/walkthrough-stages";
import { walkthroughStagesStates } from "../../src/ui/walkthrough-stages.states";
import { probe } from "../probe";

export function WalkthroughStagesFixture() {
  addTranslations({ it: italian });
  setLocale("it");
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground" style={{ direction: "ltr" }}>
      {walkthroughStagesStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <WalkthroughStages testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
