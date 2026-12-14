import type { DraftStarterRef } from "@/lib/draftStarters";

export type DraftPresetChipsState = { id: string; width: number; direction: "ltr" | "rtl" };

export const DRAFT_PRESET_STARTERS: DraftStarterRef[] = [
  { type: "command", name: "explore" },
  { type: "command", name: "debug" },
  { type: "command", name: "review" },
  { type: "command", name: "catch-up" },
  { type: "command", name: "weigh" },
];

export const draftPresetChipsStates: readonly DraftPresetChipsState[] = [
  { id: "starters-wide", width: 720, direction: "ltr" },
  { id: "starters-narrow", width: 300, direction: "ltr" },
  { id: "starters-rtl", width: 720, direction: "rtl" },
];
