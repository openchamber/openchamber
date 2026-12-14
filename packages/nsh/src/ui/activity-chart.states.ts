import type { UsageStats } from "@/lib/opencode/session-stats";

export type ActivityChartState = { id: string; width: number; direction: "ltr" | "rtl"; stats: UsageStats };

const dayKey = (date: Date) =>
  `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, "0")}-${String(date.getDate()).padStart(2, "0")}`;

const stats = (start: [number, number, number], days: number, stepsOf: (index: number) => number): UsageStats => {
  const from = new Date(start[0], start[1], start[2]).getTime();
  const to = new Date(start[0], start[1], start[2] + days).getTime();
  const activity = Array.from({ length: days }, (_, index) => ({
    date: dayKey(new Date(start[0], start[1], start[2] + index)),
    steps: stepsOf(index),
  }));
  return {
    range: { from, to },
    sessions: 0,
    subagents: 0,
    prompts: 0,
    steps: activity.reduce((sum, day) => sum + day.steps, 0),
    tokens: { input: 0, output: 0, reasoning: 0, cacheRead: 0, cacheWrite: 0, total: 0 },
    cost: 0,
    tools: { mode: "none" },
    activeDays: activity.filter((day) => day.steps > 0).length,
    streak: 0,
    activity,
    models: [],
  };
};

const fortnight = stats([2026, 10, 1], 14, (index) => [12, 0, 40, 7, 63, 21, 0, 5, 88, 34, 2, 0, 19, 51][index] ?? 0);

export const activityChartStates: readonly ActivityChartState[] = [
  { id: "activity-daily", width: 640, direction: "ltr", stats: fortnight },
  { id: "activity-weekly", width: 640, direction: "ltr", stats: stats([2026, 4, 1], 140, (index) => (index * 7) % 23) },
  { id: "activity-quiet", width: 640, direction: "ltr", stats: stats([2026, 10, 1], 7, () => 0) },
  { id: "activity-narrow", width: 320, direction: "ltr", stats: fortnight },
  { id: "activity-rtl", width: 640, direction: "rtl", stats: fortnight },
];
