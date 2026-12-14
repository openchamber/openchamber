import type { UsageHistory, UsageHistoryDay } from "@/components/views/usage/usageHistoryStore";
import type { UsageRange } from "@/components/views/usage/usageStatsModel";

export type UsageHistorySectionState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  range: UsageRange;
  project: { id: string; path: string } | null;
};

const tokens = (input: number, output: number) => ({ input, output, reasoning: 0, cacheRead: input * 2, cacheWrite: 0 });

const model = (providerID: string, modelID: string, input: number, output: number, cost: number) => ({
  providerID,
  modelID,
  variant: null,
  steps: 4,
  tokens: tokens(input, output),
  cost,
});

const day = (date: string, project: string, index: number): UsageHistoryDay => ({
  date,
  project,
  sessions: 2,
  subagents: 1,
  prompts: 3 + (index % 4),
  steps: 12,
  models: [
    model("anthropic", "claude-sonnet-4", 12000 + index * 800, 3000 + index * 150, 0.42 + index * 0.03),
    model("openai", "gpt-5", 6000 + (index % 5) * 900, 1400, index % 3 === 0 ? 0 : 0.18),
    ...(index % 4 === 1 ? [model("opencode-go", "deepseek-v4.1-flash", 20000, 5000, 0)] : []),
  ],
  unattributed: { tokens: tokens(index === 6 ? 900 : 0, 0), cost: 0 },
});

const dates = Array.from({ length: 14 }, (_, index) => `2026-11-${String(index + 1).padStart(2, "0")}`);

export const usageHistoryFixture: UsageHistory = {
  syncedAt: null,
  syncing: false,
  error: null,
  timeZone: "UTC",
  projects: [
    { key: "p-app", path: "/work/app", name: "App", opencodeProjectIDs: ["oc-app"] },
    { key: "p-site", path: "/work/site", name: null, opencodeProjectIDs: [] },
  ],
  days: dates.flatMap((date, index) => [
    day(date, "p-app", index),
    ...(index % 3 === 0 ? [day(date, "p-site", index + 1)] : []),
    ...(index === 4 ? [day(date, "chats", index)] : []),
  ]),
};

const fortnight: UsageRange = { start: "2026-11-01", end: "2026-11-14" };

export const usageHistorySectionStates: readonly UsageHistorySectionState[] = [
  { id: "history-all", width: 640, direction: "ltr", range: fortnight, project: null },
  { id: "history-project", width: 640, direction: "ltr", range: fortnight, project: { id: "p-site", path: "/work/site" } },
  { id: "history-week", width: 640, direction: "ltr", range: { start: "2026-11-10", end: "2026-11-12" }, project: null },
  { id: "history-empty", width: 640, direction: "ltr", range: { start: "2026-10-01", end: "2026-10-05" }, project: null },
  { id: "history-narrow", width: 360, direction: "ltr", range: fortnight, project: null },
  { id: "history-rtl", width: 640, direction: "rtl", range: fortnight, project: null },
];

export const usageHistoryProjectLabels = [{ id: "p-app", label: "Застосунок OpenChamber з дуже довгою назвою проєкту для перевірки обрізання" }];
