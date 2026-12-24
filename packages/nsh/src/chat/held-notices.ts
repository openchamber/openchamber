import type { Accessor } from "nsh";
import type { MessageShell } from "openchamber-native";

import { useGlobalBlockingRequestsStore } from "@/sync/global-blocking-requests";

import { select } from "../state/bind";

export function createNoticeHold(sessionId: Accessor<string | undefined>): (message: MessageShell) => boolean {
  const pageWaits = select(useGlobalBlockingRequestsStore, (state) => {
    const id = sessionId();
    return Boolean(id && state.bySession.get(id)?.pages.some((page) => !page.id.startsWith("workflow:")));
  });
  return (message) => pageWaits() && message.role === "notice" && Boolean(message.waiting);
}
