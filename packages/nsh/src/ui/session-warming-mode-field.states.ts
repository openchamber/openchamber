import type { Config } from "@/lib/opencode/model";

export const SESSION_WARMING_FIELD_ID = "session-warming-mode-field";
export const SESSION_WARMING_FRAME = { width: 720 };
export const sessionWarmingSeed = { status: "ready", enabled: false, minutes: 60 } as const;

export type WarmingFixtureState = {
  status: "loading" | "ready" | "unavailable";
  enabled: boolean;
  minutes: number;
  warming: Config["warming"];
  configRead?: "pending" | "failed";
  width?: number;
  locale?: "ar";
};

export const warmingFixtureStates = {
  "session-warming-mode-field": { ...sessionWarmingSeed, warming: false },
  "session-warming-mode-field-session": { ...sessionWarmingSeed, warming: false, enabled: true },
  "session-warming-mode-field-all": { ...sessionWarmingSeed, warming: { duration: "2 hours" } },
  "session-warming-mode-field-placeholder": { ...sessionWarmingSeed, warming: { duration: "45m" } },
  "session-warming-mode-field-loading": { ...sessionWarmingSeed, warming: true, status: "loading" },
  "session-warming-mode-field-reading": { ...sessionWarmingSeed, warming: false, configRead: "pending" },
  "session-warming-mode-field-read-error": { ...sessionWarmingSeed, warming: false, configRead: "failed" },
  "session-warming-mode-field-unavailable": { ...sessionWarmingSeed, warming: true, status: "unavailable" },
  "session-warming-mode-field-narrow": { ...sessionWarmingSeed, warming: false, enabled: true, width: 290 },
  "session-warming-mode-field-rtl": { ...sessionWarmingSeed, warming: false, locale: "ar", width: 290 },
} satisfies Record<string, WarmingFixtureState>;

export function readWarmingFixtureConfig(state: WarmingFixtureState): Promise<Pick<Config, "warming">> {
  if (state.configRead === "pending") return new Promise(() => {});
  if (state.configRead === "failed") return Promise.reject(new Error("Config unavailable"));
  return Promise.resolve({ warming: state.warming });
}
