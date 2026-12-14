import { View, host, platform } from "nsh";

import { showLocale } from "../../src/lib/i18n";
import ChatEmptyState from "../../src/ui/chat-empty-state";
import { chatEmptyStateLocale, chatEmptyStateRows } from "../../src/ui/chat-empty-state.states";
import { probe } from "../probe";

export function ChatEmptyStateFixture() {
  if (host.params.reportPlatform) probe(`platform:${platform.os}`)();
  void showLocale(chatEmptyStateLocale);

  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {chatEmptyStateRows.map((row) => (
        <View class="flex-row items-start gap-3">
          {row.map(({ id, width, height, direction, props }) => (
            <View testID={`${id}-frame`} style={{ width, height, direction }}>
              <ChatEmptyState testID={id} {...props} />
            </View>
          ))}
        </View>
      ))}
    </View>
  );
}
