import { View } from "nsh";

import { ChatQuoteBody } from "../../src/ui/chat-quote-body";
import { chatQuoteBodyStates } from "../../src/ui/chat-quote-body.states";

export function ChatQuoteBodyFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-[16px] leading-6 text-foreground">
      {chatQuoteBodyStates.map(({ id, width, direction, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ChatQuoteBody testID={id} {...props} />
        </View>
      ))}
    </View>
  );
}
