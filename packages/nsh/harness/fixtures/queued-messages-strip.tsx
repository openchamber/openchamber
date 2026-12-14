import { signal, View } from "nsh";

import { Button } from "../../src/ui/button";

import { QueuedMessagesStrip } from "../../src/ui/queued-messages-strip";
import { queuedMessagesStripStates } from "../../src/ui/queued-messages-strip.states";
import { probe } from "../probe";

const agentColorClass = (agentName: string) => (agentName === "build" ? "text-status-success" : undefined);

export function QueuedMessagesStripFixture() {
  const offline = signal(false);
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      <Button testID="queued-fixture-offline" variant="outline" size="xs" label="offline" onPress={() => offline.set(!offline())} />
      {queuedMessagesStripStates.map(({ id, width, direction, messages, props }) => (
        <View testID={`${id}-frame`} style={{ width, direction }}>
          <QueuedMessagesStrip
            testID={id}
            {...props}
            queuedMessages={messages}
            offline={offline()}
            agentColorClass={agentColorClass}
            removeFromQueue={(_target, messageId) => probe(`${id}:remove:${messageId}`)()}
            reorderQueue={(_target, fromId, toId) => probe(`${id}:reorder:${fromId}>${toId}`)()}
            onEditMessage={(messageId) => probe(`${id}:edit:${messageId}`)()}
            onSendMessage={(messageId) => probe(`${id}:send:${messageId}`)()}
          />
        </View>
      ))}
    </View>
  );
}
