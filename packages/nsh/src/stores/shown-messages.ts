import { signal } from "nsh";
import type { MessageShell } from "openchamber-native";

export function createShownMessages() {
  const all = signal<readonly MessageShell[]>([]);
  const lastConversation = signal<MessageShell | undefined>(undefined);
  const note = (messages: readonly MessageShell[]) => {
    lastConversation.set(messages.findLast((message) => (message.role === "user" && !message.waiting) || message.role === "assistant"));
    all.set([...messages]);
  };
  return { all, lastConversation, note };
}
