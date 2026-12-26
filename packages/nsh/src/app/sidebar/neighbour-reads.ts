import { platform, UrlScheme, type Accessor } from "nsh";

import { useSessionPrefetch } from "@/components/session/sidebar/list/useSessionPrefetch";
import type { Session } from "@/lib/opencode/model";
import { useUIStore } from "@/stores/useUIStore";
import { useSessionUIStore } from "@/sync/session-ui-store";

import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { readNeighbourAhead } from "../chat/history-window";

const READS_NEIGHBOURS = false;

export function asksForNeighbours(address: string | null | undefined): boolean {
  const asked = address && URL.canParse(address) ? new URL(address).searchParams.get("read-neighbours") : null;
  return asked === null ? READS_NEIGHBOURS : asked === "on";
}

export const readsNeighbours = (): boolean => asksForNeighbours(platform.os === "web" ? UrlScheme.url() : null);

export function readNeighbours(input: {
  sortedSessions: Accessor<Session[]>;
  workSessions: Accessor<readonly Session[]>;
  read: (sessionId: string) => Promise<void> | undefined;
}): void {
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const sidebarOpen = select(useUIStore, (state) => state.isSidebarOpen);
  let shown = false;
  const prefetchSession = ({ sessionID }: { sessionID: string }) => readNeighbourAhead(sessionID, () => input.read(sessionID));
  useHook(() => useSessionPrefetch({
    enabled: (shown ||= sidebarOpen()),
    currentSessionId: currentSessionId(),
    sortedSessions: input.sortedSessions(),
    workSessions: input.workSessions(),
    prefetchSession,
  }));
}
