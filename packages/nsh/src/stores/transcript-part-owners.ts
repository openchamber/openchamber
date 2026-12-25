import type { MessageShell } from "openchamber-native";

export function createPartOwners(messages: () => readonly MessageShell[], messageOf: (id: string) => MessageShell | undefined) {
  // Built on first use and then kept in step with each change, never rebuilt per change: a new row
  // asks for its part's owner as it mounts, and a long session holds thousands of parts.
  let partOwners: Map<string, string> | null = null;

  return {
    ownerOf: (partId: string) => {
      if (!partOwners) {
        partOwners = new Map();
        for (const message of messages()) for (const part of message.parts) partOwners.set(part.id, message.id);
      }
      return partOwners.get(partId);
    },
    ownParts: (message: MessageShell) => {
      if (!partOwners) return;
      const previous = messageOf(message.id);
      if (previous) for (const part of previous.parts) partOwners.delete(part.id);
      for (const part of message.parts) partOwners.set(part.id, message.id);
    },
    ownPart: (partId: string, messageId: string) => {
      partOwners?.set(partId, messageId);
    },
    forget: () => {
      partOwners = null;
    },
  };
}
