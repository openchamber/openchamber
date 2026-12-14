import type { UsageStatsEntry, UsageToolsEntry } from "@/components/views/usage/usageStatsStore";
import type { UsageCustomRange, UsageRange } from "@/components/views/usage/usageStatsModel";
import type { UsageStats } from "@/lib/opencode/session-stats";

export const usageStatsViewRange: UsageCustomRange = { start: "2026-11-01", end: "2026-11-14" };

const dayKey = (index: number) => `2026-11-${String(index + 1).padStart(2, "0")}`;

const steps = [12, 0, 40, 7, 63, 21, 0, 5, 88, 34, 2, 0, 19, 51];

const tokens = (input: number, output: number, reasoning: number, cacheRead: number, cacheWrite: number) => ({
  input,
  output,
  reasoning,
  cacheRead,
  cacheWrite,
  total: input + output + reasoning + cacheRead + cacheWrite,
});

export const usageStatsViewStats: UsageStats = {
  range: { from: new Date(2026, 10, 1).getTime(), to: new Date(2026, 10, 15).getTime() },
  sessions: 42,
  subagents: 9,
  prompts: 318,
  steps: steps.reduce((sum, value) => sum + value, 0),
  tokens: tokens(1_200_000, 340_000, 60_000, 4_800_000, 210_000),
  cost: 48.37,
  tools: { mode: "none" },
  activeDays: 10,
  streak: 3,
  activity: steps.map((value, index) => ({ date: dayKey(index), steps: value })),
  models: [
    { providerID: "anthropic", modelID: "claude-sonnet-4", variant: null, steps: 210, tokens: tokens(800_000, 220_000, 40_000, 3_600_000, 150_000), cost: 39.2 },
    { providerID: "openai", modelID: "gpt-5", variant: "high", steps: 90, tokens: tokens(400_000, 120_000, 20_000, 1_200_000, 60_000), cost: 9.17 },
  ],
};

export const usageStatsViewEntry: UsageStatsEntry = {
  stats: usageStatsViewStats,
  timeZone: "UTC",
  fetchedAt: null,
  loading: false,
  error: null,
};

export const USAGE_STATS_VIEW_ID = "usage-view";

export const USAGE_STATS_VIEW_FAILURE = "Server unreachable";

export const usageStatsViewScenarios = [
  "report",
  "loading",
  "error",
  "empty",
  "today",
  "updated",
  "refresh-failed",
  "tools-detail",
  "tools-loading",
  "tools-error",
  "models-empty",
] as const;

export type UsageStatsViewScenario = (typeof usageStatsViewScenarios)[number];

export type UsageStatsViewScenarioState = {
  range: UsageRange;
  entry: UsageStatsEntry;
  tools: UsageToolsEntry | undefined;
};

const UPDATED_AT = new Date(2026, 10, 14, 15, 5).getTime();

const emptyStats: UsageStats = {
  ...usageStatsViewStats,
  sessions: 0,
  subagents: 0,
  prompts: 0,
  steps: 0,
  tokens: tokens(0, 0, 0, 0, 0),
  cost: 0,
  activeDays: 0,
  streak: 0,
  activity: usageStatsViewStats.activity.map((day) => ({ ...day, steps: 0 })),
  models: [],
};

const toolTotals = { calls: 412, succeeded: 389, failed: 17, unfinished: 6 };

const detailTools: UsageToolsEntry = {
  tools: {
    mode: "detail",
    totals: toolTotals,
    usage: [
      { name: "read", calls: 180, succeeded: 178, failed: 2, unfinished: 0, durationP50: 42 },
      { name: "bash", calls: 120, succeeded: 104, failed: 12, unfinished: 4, durationP50: 8_400 },
      { name: "edit", calls: 96, succeeded: 93, failed: 3, unfinished: 0, durationP50: 125_000 },
      { name: "mcp_linear_list_issues_with_a_long_tool_name", calls: 16, succeeded: 14, failed: 0, unfinished: 2, durationP50: null },
      { name: "webfetch", calls: 0, succeeded: 0, failed: 0, unfinished: 0, durationP50: null },
    ],
  },
  loading: false,
  error: null,
};

export const usageStatsViewScenario = (scenario: UsageStatsViewScenario): UsageStatsViewScenarioState => {
  const report = { range: usageStatsViewRange, entry: usageStatsViewEntry, tools: undefined };
  switch (scenario) {
    case "loading":
      return { ...report, entry: { ...usageStatsViewEntry, stats: null, loading: true } };
    case "error":
      return { ...report, entry: { ...usageStatsViewEntry, stats: null, error: USAGE_STATS_VIEW_FAILURE } };
    case "empty":
      return { ...report, entry: { ...usageStatsViewEntry, stats: emptyStats } };
    case "today":
      return { ...report, range: "1d" };
    case "updated":
      return { ...report, entry: { ...usageStatsViewEntry, fetchedAt: UPDATED_AT } };
    case "refresh-failed":
      return { ...report, entry: { ...usageStatsViewEntry, fetchedAt: UPDATED_AT, error: USAGE_STATS_VIEW_FAILURE } };
    case "tools-detail":
      return { ...report, tools: detailTools };
    case "tools-loading":
      return { ...report, tools: { tools: null, loading: true, error: null } };
    case "tools-error":
      return { ...report, tools: { tools: null, loading: false, error: USAGE_STATS_VIEW_FAILURE } };
    case "models-empty":
      return { ...report, entry: { ...usageStatsViewEntry, stats: { ...usageStatsViewStats, models: [] } } };
    default:
      return report;
  }
};
