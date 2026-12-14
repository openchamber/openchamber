import { host, platform, View } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import { CopyMessageLinkButton } from "../../src/ui/copy-message-link-button";
import { copyMessageLinkButtonLocale, copyMessageLinkButtonStates } from "../../src/ui/copy-message-link-button.states";
import { probe } from "../probe";

export function CopyMessageLinkButtonFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  void showLocale(copyMessageLinkButtonLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-12 bg-background px-24 py-14 text-foreground">
      {copyMessageLinkButtonStates.map(({ id, width, direction }) => (
        <View
          testID={`${id}-frame`}
          class="flex-row"
          style={{ width, direction }}
          focusable={false}
          onTouchStart={probe(`${id}:parentPointerDown`)}
          onPress={probe(`${id}:parentPress`)}
        >
          <CopyMessageLinkButton testID={id} onCopyLink={probe(`${id}:onCopyLink`)} />
        </View>
      ))}
    </View>
  );
}
