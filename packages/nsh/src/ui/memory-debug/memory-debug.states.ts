export type StreamPerfEntry = {
  metric: string;
  count: number;
  avg: number;
  max: number;
  total: number;
  last: number;
};

export type StreamPerfSnapshot = {
  enabled: boolean;
  startedAt: number | null;
  lastUpdatedAt: number | null;
  durationMs: number;
  entries: StreamPerfEntry[];
};

export type RequestsInFlightSnapshot = {
  enabled: boolean;
  startedAt: number | null;
  durationMs: number;
  inFlight: number;
  peak: number;
  totalStarted: number;
  totalSettled: number;
  samples: number[];
  ageP50: number;
  ageP90: number;
  ageP99: number;
  ageMax: number;
  peakAgeMs: number;
  p50Samples: number[];
  p90Samples: number[];
  p99Samples: number[];
  maxSamples: number[];
  sampleCount: number;
  lastSampleAt: number | null;
  windowSeconds: number;
};

export type SessionMemoryState = {
  isStreaming: boolean;
  isZombie?: boolean;
  lastAccessedAt: number;
  backgroundMessageCount: number;
};

export type DebugSession = { id: string; title?: string };

export type DebugMessage = { role: string };

export type DebugTab = "memory" | "streaming" | "requests";

export const MEMORY_LIMITS = { maxSessions: 3, zombieTimeoutMs: 10 * 60 * 1000, backgroundTrimLimit: 120 };

export const MEMORY_FRAME = { width: 480, height: 1100 };

type FixtureMessage = { role: "user" | "assistant" };

const messages = (user: number, assistant: number): FixtureMessage[] =>
  Array.from({ length: user + assistant }, (_, index) => ({ role: index < user ? "user" : "assistant" }));

export const debugSessions: DebugSession[] = [
  { id: "ses_alpha", title: "Port the dialog family to NSH" },
  { id: "ses_beta", title: "Fix the sidebar resize jitter" },
  { id: "ses_gamma", title: "" },
  { id: "ses_delta", title: "Release notes for 1.4" },
];

export const debugMessages = {
  ses_alpha: messages(20, 22),
  ses_beta: messages(6, 6),
  ses_gamma: messages(1, 2),
} satisfies Record<string, DebugMessage[]>;

export const debugMemoryState = {
  ses_alpha: { isStreaming: true, lastAccessedAt: 4000, backgroundMessageCount: 0 },
  ses_beta: { isStreaming: false, isZombie: true, lastAccessedAt: 3000, backgroundMessageCount: 0 },
  ses_gamma: { isStreaming: false, lastAccessedAt: 2000, backgroundMessageCount: 5 },
} satisfies Record<string, SessionMemoryState>;

export const DEBUG_CURRENT_SESSION = "ses_alpha";

export const DEBUG_GITHUB_REQUESTS = 17;

export const streamCounters: { metric: string; count: number; total: number; max: number; last: number }[] = [
  { metric: "ui.message_list.render", count: 48, total: 96.5, max: 6.25, last: 1.5 },
  { metric: "ui.message_list.render.streaming", count: 31, total: 70.25, max: 5.5, last: 2.25 },
  { metric: "ui.chat_message.render", count: 120, total: 60, max: 2.5, last: 0.5 },
  { metric: "ui.chat_message.render.streaming", count: 64, total: 41.5, max: 3, last: 0.75 },
  { metric: "ui.chat_message.render.static_during_stream", count: 12, total: 4.5, max: 0.75, last: 0.25 },
  { metric: "ui.chat_message.render.static_outside_active_turn_during_stream", count: 3, total: 1.25, max: 0.5, last: 0.5 },
];

export const vscodeCounters: typeof streamCounters = [
  { metric: "vscode.bridge.post_message", count: 22, total: 8.75, max: 1.25, last: 0.5 },
];

export function perfEntries(counters: typeof streamCounters): StreamPerfEntry[] {
  return counters
    .map((bucket) => ({
      metric: bucket.metric,
      count: bucket.count,
      avg: bucket.count > 0 ? Number((bucket.total / bucket.count).toFixed(3)) : 0,
      max: Number(bucket.max.toFixed(3)),
      total: Number(bucket.total.toFixed(3)),
      last: Number(bucket.last.toFixed(3)),
    }))
    .sort((a, b) => b.total - a.total || b.count - a.count);
}

const wave = (length: number, scale: number, offset: number) =>
  Array.from({ length }, (_, at) => Math.max(0, Math.round((Math.sin((at + offset) / 4) + 1) * scale)));

export const requestsFixture = {
  inFlight: 3,
  peak: 9,
  totalStarted: 412,
  totalSettled: 409,
  samples: wave(90, 4, 0),
  p50Samples: wave(90, 120, 1),
  p90Samples: wave(90, 260, 2),
  p99Samples: wave(90, 420, 3),
  maxSamples: wave(90, 610, 4),
  peakAgeMs: 2140,
  sampleCount: 90,
  windowSeconds: 300,
};

export const memoryDebugUnits = ["memory-debug", "memory-debug-streaming", "memory-debug-requests"] as const;

export type MemoryDebugUnit = (typeof memoryDebugUnits)[number];

export const unitTab = {
  "memory-debug": "memory",
  "memory-debug-streaming": "streaming",
  "memory-debug-requests": "requests",
} satisfies Record<MemoryDebugUnit, DebugTab>;

export const memoryTestIds = {
  panel: "debug-panel",
  title: "debug-title",
  tabs: "debug-tabs",
  tab: (tab: DebugTab) => `debug-tab-${tab}`,
  card: (at: number) => `debug-card-${at}`,
  cardLabel: (at: number) => `debug-card-${at}-label`,
  cardValue: (at: number) => `debug-card-${at}-value`,
  sessionRow: (at: number) => `debug-session-${at}`,
  sessionTitle: (at: number) => `debug-session-${at}-title`,
  logState: "debug-log-state",
  copyRow: "debug-copy-row",
  copyHint: "debug-copy-hint",
  copyJson: "debug-copy-json",
  perfEntry: (at: number) => `debug-perf-${at}`,
  perfMetric: (at: number) => `debug-perf-${at}-metric`,
  chart: (at: number) => `debug-chart-${at}`,
};

export function streamSnapshotOf(counters: typeof streamCounters): StreamPerfSnapshot {
  return { enabled: true, startedAt: 1, lastUpdatedAt: 1, durationMs: 1100, entries: perfEntries(counters) };
}

export function requestsSnapshotOf(fixture: typeof requestsFixture): RequestsInFlightSnapshot {
  return {
    enabled: true,
    startedAt: 1,
    durationMs: 1100,
    ageP50: 0,
    ageP90: 0,
    ageP99: 0,
    ageMax: 0,
    lastSampleAt: 1,
    ...fixture,
  };
}
