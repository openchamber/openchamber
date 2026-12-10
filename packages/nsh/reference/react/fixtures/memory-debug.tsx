import { useEffect, useState } from "react";
import { OpenCode } from "@opencode/client";

import { MemoryDebugPanel } from "@/components/ui/MemoryDebugPanel";
import { TooltipProvider } from "@/components/ui/tooltip";
import { I18nProvider } from "@/lib/i18n";
import type { Message, Session } from "@/lib/opencode/model";
import { useGitHubPrStatusStore } from "@/stores/useGitHubPrStatusStore";
import { setStreamPerfEnabled } from "@/stores/utils/streamDebug";
import { useSessionUIStore } from "@/sync/session-ui-store";
import { SyncProvider, useDirectoryStore } from "@/sync/sync-context";
import { useViewportStore } from "@/sync/viewport-store";

import {
  DEBUG_CURRENT_SESSION,
  DEBUG_GITHUB_REQUESTS,
  MEMORY_FRAME,
  debugMemoryState,
  debugMessages,
  debugSessions,
  memoryTestIds as ids,
  requestsFixture,
  streamCounters,
  unitTab,
  vscodeCounters,
} from "../../../src/ui/memory-debug/memory-debug.states";
import type { MemoryDebugUnit } from "../../../src/ui/memory-debug/memory-debug.states";

const sdk = () =>
  OpenCode.make({
    baseUrl: "https://sync.test",
    fetch: async (request) => {
      const path = new URL(request instanceof Request ? request.url : request.toString()).pathname;
      if (path.endsWith("/event")) return new Response(new ReadableStream(), { headers: { "content-type": "text/event-stream" } });
      const body = path.endsWith("/location") ? { directory: "/repo", project: { id: "project", directory: "/repo", canonical: "/repo" } } : path.endsWith("/session/active") ? {} : { data: [] };
      return new Response(JSON.stringify(body), { headers: { "content-type": "application/json" } });
    },
  });

const counters = (list: typeof streamCounters) => new Map(list.map(({ metric, ...bucket }) => [metric, bucket]));

function seedGlobals() {
  setStreamPerfEnabled(true);
  window.__openchamberStreamPerfState = { counters: counters(streamCounters), startedAt: Date.now(), lastUpdatedAt: Date.now() };
  window.__openchamberVsCodeStreamPerfState = { counters: counters(vscodeCounters), startedAt: Date.now(), lastUpdatedAt: Date.now() };
  window.localStorage.setItem("openchamber_requests_in_flight", "1");
  window.__openchamberRequestsInFlight__ = {
    enabled: true,
    startedAt: Date.now(),
    ...requestsFixture,
    inFlightStarts: new Map<number, number>(),
    lastSampleAt: Date.now(),
    fetchWrapped: true,
    originalFetch: null,
    sampleTimer: null,
  };
  useSessionUIStore.setState({ currentSessionId: DEBUG_CURRENT_SESSION });
  useViewportStore.setState({
    sessionMemoryState: new Map(Object.entries(debugMemoryState).map(([id, state]) => [id, { viewportAnchor: 0, ...state }])),
  });
  useGitHubPrStatusStore.setState({ totalRequestCount: DEBUG_GITHUB_REQUESTS });
}

function label(root: HTMLElement) {
  const panel = root.querySelector('[data-slot="card"]');
  if (!panel) return;
  panel.setAttribute("data-testid", ids.panel);
  panel.querySelector("h3")?.setAttribute("data-testid", ids.title);
  const tabs = panel.children[1];
  tabs?.setAttribute("data-testid", ids.tabs);
  const order = ["memory", "streaming", "requests"] as const;
  [...(tabs?.querySelectorAll("button") ?? [])].forEach((button, at) => button.setAttribute("data-testid", ids.tab(order[at])));
  panel.querySelectorAll("div.rounded-md.p-2:not(.border)").forEach((card, at) => {
    card.setAttribute("data-testid", ids.card(at));
    card.children[0]?.setAttribute("data-testid", ids.cardLabel(at));
    if (card.children[0]?.textContent !== "Tracking") card.children[1]?.setAttribute("data-testid", ids.cardValue(at));
  });
  panel.querySelectorAll("div.rounded.p-1\\.5").forEach((row, at) => {
    row.setAttribute("data-testid", ids.sessionRow(at));
    row.querySelector(".truncate")?.setAttribute("data-testid", ids.sessionTitle(at));
  });
  for (const button of panel.querySelectorAll("button")) {
    if (button.textContent === "Log State") button.setAttribute("data-testid", ids.logState);
    if (button.textContent === "Copy JSON") button.setAttribute("data-testid", ids.copyJson);
  }
  const copyRow = panel.querySelector("div.rounded-md.border.px-3");
  copyRow?.setAttribute("data-testid", ids.copyRow);
  copyRow?.querySelector("span")?.setAttribute("data-testid", ids.copyHint);
  panel.querySelectorAll("div.rounded-md.border.p-2").forEach((entry, at) => {
    entry.setAttribute("data-testid", ids.perfEntry(at));
    entry.children[0]?.setAttribute("data-testid", ids.perfMetric(at));
  });
  panel.querySelectorAll('svg[role="img"]').forEach((chart, at) => chart.setAttribute("data-testid", ids.chart(at)));
}

function Seeder({ unit }: { unit: MemoryDebugUnit }) {
  const store = useDirectoryStore("/repo");
  const [ready, setReady] = useState(false);
  useEffect(() => {
    const seed = () =>
      store.setState({
        session: debugSessions.map((session): Session => ({
          ...session,
          title: session.title ?? "",
          directory: "/repo",
          projectID: "project",
          cost: 0,
          tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
          time: { created: 1, updated: 1 },
        })),
        message: Object.fromEntries(
          Object.entries(debugMessages).map(([sessionID, list]): [string, Message[]] => [
            sessionID,
            list.map(({ role }, at): Message => {
              const info = { id: `${sessionID}-${at}`, sessionID, time: { created: at + 1, completed: at + 2 } };
              return role === "assistant"
                ? { ...info, role, agent: "fixture", providerID: "fixture", modelID: "fixture" }
                : { ...info, role };
            }),
          ]),
        ),
      });
    seed();
    const again = window.setTimeout(seed, 300);
    setReady(true);
    return () => window.clearTimeout(again);
  }, [store]);
  useEffect(() => {
    if (!ready) return;
    const tab = unitTab[unit];
    const timer = window.setTimeout(() => {
      const root = document.getElementById("memory-frame");
      if (!root) return;
      if (tab !== "memory") {
        const name = tab === "streaming" ? "Streaming" : "Requests";
        [...root.querySelectorAll("button")].find((button) => button.textContent === name)?.click();
      }
      window.setTimeout(() => label(root), 100);
    }, 500);
    return () => window.clearTimeout(timer);
  }, [ready, unit]);
  return ready ? <MemoryDebugPanel onClose={() => {}} /> : null;
}

function MemoryFrame({ unit }: { unit: MemoryDebugUnit }) {
  const [seeded] = useState(() => {
    seedGlobals();
    return true;
  });
  return (
    <div id="memory-frame" style={{ position: "relative", transform: "translateZ(0)", overflow: "hidden", ...MEMORY_FRAME }}>
      {seeded ? (
        <I18nProvider>
          <TooltipProvider>
            <SyncProvider sdk={sdk()} directory="/repo">
              <Seeder unit={unit} />
            </SyncProvider>
          </TooltipProvider>
        </I18nProvider>
      ) : null}
    </div>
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
