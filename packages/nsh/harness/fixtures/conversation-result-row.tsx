import { View } from "nsh";

import { ConversationResultRow } from "../../src/ui/conversation-result-row";
import { conversationResultRowStates } from "../../src/ui/conversation-result-row.states";
import { probe } from "../probe";

export function ConversationResultRowFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {conversationResultRowStates.map(({ id, width, direction, result, excerptSegments, contextItems, showMoreMatches, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <ConversationResultRow
            testID={id}
            {...props}
            result={result}
            excerptSegments={excerptSegments}
            contextItems={contextItems}
            onOpen={probe(`${id}:onOpen`)}
            onOpenExcerpt={probe(`${id}:onOpenExcerpt`)}
            onShowMoreMatches={showMoreMatches ? probe(`${id}:onShowMoreMatches`) : undefined}
          />
        </View>
      ))}
    </View>
  );
}
