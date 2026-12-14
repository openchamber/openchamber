import { host, platform, View } from "nsh";

import { SessionMentionChipButton } from "../../src/ui/session-mention-chip-button";
import { sessionMentionChipButtonStates } from "../../src/ui/session-mention-chip-button.states";
import { probe } from "../probe";

export function SessionMentionChipButtonFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground antialiased text-[14px] leading-[21px]">
      {sessionMentionChipButtonStates.map(({ id, width, direction, chip, target }) => (
        <View testID={`${id}-frame`} class="flex-row" style={{ width, direction }} onPress={probe(`${id}:row`)}>
          <SessionMentionChipButton
            testID={id}
            chip={chip}
            target={target}
            openSessionLink={(sessionId, messageId) => probe(`${id}:open:${sessionId}:${messageId ?? ""}`)()}
          />
        </View>
      ))}
    </View>
  );
}
