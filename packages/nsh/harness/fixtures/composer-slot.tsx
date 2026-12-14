import { View } from "nsh";

import { t } from "../../src/lib/i18n";
import { ComposerSlot } from "../../src/ui/composer-slot";
import { composerSlotHeight, composerSlotStates } from "../../src/ui/composer-slot.states";
import { Composer } from "../../src/ui/composer/Composer";
import { probe } from "../probe";

export function ComposerSlotFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {composerSlotStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, height: composerSlotHeight, direction }} class="relative">
          <ComposerSlot
            {...props}
            testID={id}
            draftBottomPadding={48}
            attachComposerSlot={probe(`${id}:attachComposerSlot`)}
            onResumeToLatest={probe(`${id}:resume`)}
            onStatusOverlayNode={probe(`${id}:status-overlay`)}
            scrollToBottomOnSend={probe(`${id}:send`)}
            onAbortOperation={(sessionId) => probe(`${id}:stop:${sessionId}`)()}
            renderChatInput={(slot) => (
              <Composer
                placeholder={t("chat.chatInput.placeholder.chat")}
                testID={`${id}-editor`}
                onSend={() => slot.scrollToBottom()}
              />
            )}
          />
        </View>
      ))}
    </View>
  );
}
