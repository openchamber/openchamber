import { signal, View } from "nsh";

import { MemoryDebugPanel } from "../../src/ui/memory-debug/memory-debug-panel";
import {
  DEBUG_CURRENT_SESSION,
  DEBUG_GITHUB_REQUESTS,
  MEMORY_FRAME,
  debugMemoryState,
  debugMessages,
  debugSessions,
  memoryTestIds,
  requestsFixture,
  requestsSnapshotOf,
  streamCounters,
  streamSnapshotOf,
  unitTab,
  vscodeCounters,
} from "../../src/ui/memory-debug/memory-debug.states";
import type { MemoryDebugUnit, StreamPerfSnapshot } from "../../src/ui/memory-debug/memory-debug.states";
import { probe } from "../probe";

const EMPTY_STREAM: StreamPerfSnapshot = { enabled: true, startedAt: 1, lastUpdatedAt: null, durationMs: 0, entries: [] };

function MemoryFrame(props: { unit: MemoryDebugUnit; copyFails?: boolean }) {
  const open = signal(true);
  const stream = signal(streamSnapshotOf(streamCounters));
  const vscode = signal(streamSnapshotOf(vscodeCounters));
  const requests = signal(requestsSnapshotOf(requestsFixture));
  return (
    <View testID="fixture" class="self-start bg-background text-foreground" style={MEMORY_FRAME}>
      {open() ? (
        <MemoryDebugPanel
          defaultTab={unitTab[props.unit]}
          onClose={() => {
            probe("close")();
            open.set(false);
          }}
          currentSessionId={DEBUG_CURRENT_SESSION}
          sessions={debugSessions}
          messages={debugMessages}
          sessionMemoryState={debugMemoryState}
          totalGitHubRequests={DEBUG_GITHUB_REQUESTS}
          streamSnapshot={stream()}
          vscodeStreamSnapshot={vscode()}
          requestsSnapshot={requests()}
          onResetStreamPerf={() => {
            probe("reset-stream")();
            stream.set(EMPTY_STREAM);
            vscode.set(EMPTY_STREAM);
          }}
          onResetRequests={() => {
            probe("reset-requests")();
            requests.set(requestsSnapshotOf({ ...requestsFixture, samples: [], p50Samples: [], p90Samples: [], p99Samples: [], maxSamples: [] }));
          }}
          onCopyStreamingDebug={() => {
            probe("copy")();
            return props.copyFails !== true;
          }}
          onLogState={probe("log")}
          testIDs={memoryTestIds}
        />
      ) : null}
    </View>
  );
}

export function MemoryDebugFixture() {
  return <MemoryFrame unit="memory-debug" />;
}

export function MemoryDebugStreamingFixture() {
  return <MemoryFrame unit="memory-debug-streaming" />;
}

export function MemoryDebugRequestsFixture() {
  return <MemoryFrame unit="memory-debug-requests" />;
}

export function MemoryDebugCopyFailsFixture() {
  return <MemoryFrame unit="memory-debug-streaming" copyFails />;
}
