import type { MessagePage } from "@/lib/opencode/client";

export function contextMessagePage(items: MessagePage["items"], revertMessageId?: string): MessagePage["items"] {
  const records = new Map<string, MessagePage["items"][number]>();
  for (let index = items.length - 1; index >= 0; index -= 1) {
    const record = items[index];
    if (record.info.id) records.set(record.info.id, record);
  }
  const messages = [...records.values()];
  const cut = revertMessageId ? messages.findIndex(({ info }) => info.id === revertMessageId) : -1;
  return cut < 0 ? messages : messages.slice(0, cut);
}
