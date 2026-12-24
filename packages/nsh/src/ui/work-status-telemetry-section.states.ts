import type { CompletedTurnStats } from "@/components/chat/work-status/telemetry";

export type TelemetryUserRecord = { role: "user"; id: string; created: number };

export type TelemetryPartRecord =
  | { type: "text"; id: string; text: string; start: number; end: number }
  | { type: "reasoning"; id: string; text: string; start: number; end: number }
  | { type: "tool"; id: string; tool: string; start: number; end: number };

export type TelemetryAssistantRecord = {
  role: "assistant";
  id: string;
  created: number;
  completed: number;
  firstToken?: number;
  cost: number;
  tokens: { input: number; output: number; reasoning: number; cache: { read: number; write: number } };
  parts: readonly TelemetryPartRecord[];
};

export type TelemetryRecord = TelemetryUserRecord | TelemetryAssistantRecord;

export type WorkStatusTelemetrySectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  sessionId: string | null;
  status: "idle" | "busy" | "retry" | "unknown";
  records: readonly TelemetryRecord[];
  props: {
    idle: boolean;
    stats: CompletedTurnStats | null;
  };
};

export const TELEMETRY_DIRECTORY = "/repo";

const RESPONSE_RATE = 300 / 2.8;

const twoSteps = (prefix: string): readonly TelemetryRecord[] => [
  { role: "user", id: `${prefix}-user-1`, created: 1000 },
  {
    role: "assistant", id: `${prefix}-step-1`, created: 2000, completed: 6000, firstToken: 2500, cost: 0.01,
    tokens: { input: 1000, output: 100, reasoning: 50, cache: { read: 3000, write: 0 } },
    parts: [
      { type: "reasoning", id: `${prefix}-reasoning`, text: "Reading the file", start: 2400, end: 2600 },
      { type: "tool", id: `${prefix}-tool`, tool: "read", start: 3000, end: 5000 },
    ],
  },
  {
    role: "assistant", id: `${prefix}-step-2`, created: 6000, completed: 10000, firstToken: 6300, cost: 0.0123,
    tokens: { input: 500, output: 300, reasoning: 0, cache: { read: 1500, write: 0 } },
    parts: [{ type: "text", id: `${prefix}-text`, text: "Done", start: 6200, end: 9000 }],
  },
];

const twoStepStats = (prefix: string): CompletedTurnStats => ({
  lastAssistantMessageId: `${prefix}-step-2`,
  previousTurn: false,
  stepsCount: 2,
  elapsedDurationMs: 9000,
  totalLlmDurationMs: 6000,
  totalToolDurationMs: 2000,
  avgTtftMs: 300,
  avgFirstOutputMs: 400,
  tokensPerSecond: 75,
  responseTokensPerSecond: RESPONSE_RATE,
  inputTokens: 1500,
  outputTokens: 400,
  reasoningTokens: 50,
  totalGeneratedTokens: 450,
  cacheHitPercent: 75,
  cost: 0.01 + 0.0123,
});

const oneStep = (prefix: string, cost: number): TelemetryAssistantRecord => ({
  role: "assistant", id: `${prefix}-step-1`, created: 2000, completed: 7000, cost,
  tokens: { input: 100, output: 20, reasoning: 10, cache: { read: 40, write: 0 } },
  parts: [{ type: "text", id: `${prefix}-text`, text: "Final reply", start: 3000, end: 5000 }],
});

const oneStepStats = (prefix: string, cost: number, previousTurn: boolean): CompletedTurnStats => ({
  lastAssistantMessageId: `${prefix}-step-1`,
  previousTurn,
  stepsCount: 1,
  elapsedDurationMs: 6000,
  totalLlmDurationMs: 5000,
  totalToolDurationMs: 0,
  avgTtftMs: 1000,
  avgFirstOutputMs: null,
  tokensPerSecond: 6,
  responseTokensPerSecond: 10,
  inputTokens: 100,
  outputTokens: 20,
  reasoningTokens: 10,
  totalGeneratedTokens: 30,
  cacheHitPercent: 29,
  cost,
});

const free = (id: string, width: number, direction: "ltr" | "rtl"): WorkStatusTelemetrySectionState => ({
  id, width, direction, sessionId: `${id}-session`, status: "idle",
  records: [{ role: "user", id: `${id}-user-1`, created: 1000 }, oneStep(id, 0)],
  props: { idle: true, stats: oneStepStats(id, 0, false) },
});

const sparse = free("work-status-telemetry-section-sparse", 320, "ltr");
const sparseRecords = sparse.records.map((record) => record.role === "assistant" ? { ...record, parts: [] } : record);
const sparseStats = { ...oneStepStats(sparse.id, 0, false), avgTtftMs: null, responseTokensPerSecond: null };
const unknown = free("work-status-telemetry-section-unknown", 320, "ltr");

export const workStatusTelemetrySectionStates: readonly WorkStatusTelemetrySectionState[] = [
  {
    id: "work-status-telemetry-section-base", width: 320, direction: "ltr", sessionId: "work-status-telemetry-section-base-session", status: "idle",
    records: twoSteps("work-status-telemetry-section-base"),
    props: { idle: true, stats: twoStepStats("work-status-telemetry-section-base") },
  },
  free("work-status-telemetry-section-free", 320, "ltr"),
  { ...sparse, records: sparseRecords, props: { idle: true, stats: sparseStats } },
  { ...unknown, status: "unknown", props: { idle: false, stats: null } },
  {
    id: "work-status-telemetry-section-previous", width: 320, direction: "ltr", sessionId: "work-status-telemetry-section-previous-session", status: "busy",
    records: [
      { role: "user", id: "work-status-telemetry-section-previous-user-1", created: 1000 },
      oneStep("work-status-telemetry-section-previous", 0.01),
      { role: "user", id: "work-status-telemetry-section-previous-user-2", created: 8000 },
    ],
    props: { idle: false, stats: oneStepStats("work-status-telemetry-section-previous", 0.01, true) },
  },
  {
    id: "work-status-telemetry-section-no-stats", width: 320, direction: "ltr", sessionId: "work-status-telemetry-section-no-stats-session", status: "idle",
    records: [{ role: "user", id: "work-status-telemetry-section-no-stats-user-1", created: 1000 }],
    props: { idle: true, stats: null },
  },
  {
    id: "work-status-telemetry-section-no-session", width: 320, direction: "ltr", sessionId: null, status: "idle",
    records: [],
    props: { idle: false, stats: null },
  },
  free("work-status-telemetry-section-narrow", 200, "ltr"),
  free("work-status-telemetry-section-rtl", 320, "rtl"),
];

export const telemetryTransitions = ["waiting", "ready", "busy", "retry", "corrected", "invalidated", "empty", "other-session", "other-directory"] as const;
export type TelemetryTransition = (typeof telemetryTransitions)[number];
export const TELEMETRY_LIVE_ID = "work-status-telemetry-section-live";
export const TELEMETRY_LIVE_SESSION = "fixture-live-session";
export const telemetryLiveUser: TelemetryUserRecord = { role: "user", id: "fixture-user", created: 1000 };
export const telemetryLiveReply = oneStep("fixture-live", 0);
export const telemetryLiveStats = oneStepStats("fixture-live", 0, false);
export const telemetryCorrectedReply = {
  ...telemetryLiveReply,
  parts: [{ type: "text", id: "fixture-live-text", text: "Final reply", start: 3000, end: 4000 }],
} satisfies TelemetryAssistantRecord;

export const TELEMETRY_DURATIONS: ReadonlyMap<number, string> = new Map([
  [0, "0.0s"], [300, "0.3s"], [400, "0.4s"], [1000, "1.0s"], [2000, "2.0s"], [5000, "5.0s"], [6000, "6.0s"], [9000, "9.0s"],
]);

export const TELEMETRY_TOKENS: ReadonlyMap<number, string> = new Map([
  [30, "30"], [100, "100"], [450, "450"], [1500, "1.5K"],
]);

export const TELEMETRY_RATES: ReadonlyMap<number, string> = new Map([
  [6, "~6 tok/s"], [10, "~10 tok/s"], [20, "~20 tok/s"], [75, "~75 tok/s"], [RESPONSE_RATE, "~107 tok/s"],
]);

export const TELEMETRY_ROW_KEYS = ["response", "speed", "elapsed", "llm", "tool", "ttft", "first-output", "steps", "tokens", "cache-hit", "cost"] as const;

export function telemetryRowKeys(stats: CompletedTurnStats | null): string[] {
  if (!stats) return [];
  const shown = {
    response: stats.responseTokensPerSecond !== null,
    speed: stats.tokensPerSecond !== null,
    elapsed: stats.elapsedDurationMs !== null,
    llm: stats.totalLlmDurationMs !== null,
    tool: stats.totalToolDurationMs !== null,
    ttft: stats.avgTtftMs !== null,
    "first-output": stats.avgFirstOutputMs !== null,
    steps: stats.stepsCount > 1,
    tokens: stats.inputTokens !== null && stats.outputTokens !== null && stats.reasoningTokens !== null && stats.totalGeneratedTokens !== null,
    "cache-hit": stats.cacheHitPercent !== null,
    cost: stats.cost !== null,
  } satisfies Record<(typeof TELEMETRY_ROW_KEYS)[number], boolean>;
  return TELEMETRY_ROW_KEYS.filter((key) => shown[key]);
}
