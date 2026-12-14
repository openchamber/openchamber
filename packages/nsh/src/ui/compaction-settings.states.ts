import type { Config } from "@/lib/opencode/model";

export type CompactionSettingsState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
};

export const compactionSettingsConfig: Config = {
  compaction: { auto: true, buffer: "20%", keep: { tokens: 12_345 }, background: false },
};

export const COMPACTION_SETTINGS_OPENCODE_VERSION = "2.4.0";

export const compactionSettingsStates: readonly CompactionSettingsState[] = [
  { id: "compaction-settings-base", width: 640, direction: "ltr" },
  { id: "compaction-settings-narrow", width: 360, direction: "ltr" },
  { id: "compaction-settings-rtl", width: 640, direction: "rtl" },
];
