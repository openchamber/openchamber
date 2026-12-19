import { opencodeClient } from "@/lib/opencode/client";

export type PreparedChat = { directory: string; cleanup: (directory: string) => Promise<void> };

export function removeUnusedChatFolder(chat: PreparedChat, createWasSent: boolean, isCurrent: () => boolean): void {
  if (createWasSent && !isCurrent()) return;
  const removal = createWasSent
    ? opencodeClient.listSessions(chat.directory).then((sessions) => (sessions.length === 0 && isCurrent() ? chat.cleanup(chat.directory) : undefined))
    : chat.cleanup(chat.directory);
  void removal.catch((error: Error) => console.warn("[composer] prepared chat folder left in place", error));
}
