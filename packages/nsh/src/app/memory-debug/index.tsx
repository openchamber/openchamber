import { cleanup, effect, signal, untracked } from "nsh";
import { Transcript } from "openchamber-native";

import { getBackgroundTrimLimit, MEMORY_LIMITS } from "@/stores/types/sessionTypes";
import { useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";
import { getRequestsInFlightSnapshot, resetRequestsInFlight, setRequestsInFlightTrackingEnabled } from "@/stores/utils/requestsInFlight";
import { getStreamPerfSnapshot, getVsCodeStreamPerfSnapshot, resetStreamPerf, setStreamPerfMemoryDebugEnabled } from "@/stores/utils/streamDebug";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { useSessions } from "@/sync/sync-context";
import { useViewportStore } from "@/sync/viewport-store";

import { transcript } from "../../sources/desktop-data";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { MemoryDebugPanel, type MemoryDebugPanelProps } from "../../ui/memory-debug/memory-debug-panel";

const REFRESH_MS = 500;

export function MemoryDebugHost(props: { onClose: () => void }) {
  setStreamPerfMemoryDebugEnabled(true);
  setRequestsInFlightTrackingEnabled(true);
  cleanup(() => {
    setStreamPerfMemoryDebugEnabled(false);
    setRequestsInFlightTrackingEnabled(false);
  });
  const read = () => ({ stream: getStreamPerfSnapshot(), vscode: getVsCodeStreamPerfSnapshot(), requests: getRequestsInFlightSnapshot() });
  const figures = signal(read());
  const refresh = () => figures.set(read());
  const timer = setInterval(refresh, REFRESH_MS);
  cleanup(() => clearInterval(timer));
  const messages = signal<MemoryDebugPanelProps["messages"]>({});
  effect(() => {
    const { session, loaded } = transcript();
    if (!session || !loaded) {
      untracked(() => messages.set({}));
      return;
    }
    const readMessages = () => messages.set({ [session]: Transcript.messages() });
    untracked(readMessages);
    return Transcript.subscribe((changes) => {
      if (changes.some(({ kind }) => kind !== "busy" && kind !== "part")) readMessages();
    });
  });
  const currentSessionId = select(useSessionUIStore, (state) => state.currentSessionId);
  const memoryStates = select(useViewportStore, (state) => state.sessionMemoryState);
  const githubRequests = select(useGitHubPrStatusStore, (state) => state.totalRequestCount);
  const sessions = useHook(() => useSessions());
  return <MemoryDebugPanel
    onClose={props.onClose}
    currentSessionId={currentSessionId()}
    sessions={sessions()}
    messages={messages()}
    sessionMemoryState={Object.fromEntries(memoryStates())}
    totalGitHubRequests={githubRequests()}
    limits={{ maxSessions: MEMORY_LIMITS.MAX_SESSIONS, zombieTimeoutMs: MEMORY_LIMITS.ZOMBIE_TIMEOUT, backgroundTrimLimit: getBackgroundTrimLimit() }}
    streamSnapshot={figures().stream}
    vscodeStreamSnapshot={figures().vscode}
    requestsSnapshot={figures().requests}
    onResetStreamPerf={() => { resetStreamPerf(); refresh(); }}
    onResetRequests={() => { resetRequestsInFlight(); refresh(); }}
  />;
}
