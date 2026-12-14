import { host, platform, View } from "nsh";
import { addTranslations, setLocale } from "nsh/i18n";

import french from "../../src/lib/i18n/catalogs/fr.json";
import { ReceivedPageSender } from "../../src/ui/received-page-sender";
import { receivedPageSenderFrameHeight, receivedPageSenderLocale, receivedPageSenderStates } from "../../src/ui/received-page-sender.states";
import { probe } from "../probe";

export function ReceivedPageSenderFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  addTranslations({ [receivedPageSenderLocale]: french });
  setLocale(receivedPageSenderLocale);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased">
      {receivedPageSenderStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height: receivedPageSenderFrameHeight, direction }}>
          <ReceivedPageSender testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
