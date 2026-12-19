import { useMessageQueueStore } from "@/stores/messageQueueStore";

import { QueuedMessagesStrip } from "../../ui/queued-messages-strip";
import type { createMessageQueue } from "./message-queue";

type QueuedMessagesHostProps = {
  queue: ReturnType<typeof createMessageQueue>;
  agentName: string | null;
  offline: boolean;
  onSend: (messageId: string) => void;
  focus: () => void;
};

export function QueuedMessagesHost(props: QueuedMessagesHostProps) {
  const store = useMessageQueueStore.getState();
  return (
    <QueuedMessagesStrip
      testID="composer-queue"
      target={props.queue.target()}
      queuedMessages={props.queue.messages()}
      composerAgentName={props.agentName}
      onEditMessage={(messageId) => props.queue.edit(messageId, () => setTimeout(props.focus, 0))}
      onSendMessage={props.onSend}
      removeFromQueue={store.removeFromQueue}
      reorderQueue={store.reorderQueue}
      capturePendingQueueItem={(target, messageId) => store.capturePendingQueueItem(target, messageId, props.queue.signal())}
      offline={props.offline}
    />
  );
}
