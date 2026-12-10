import type { Celebration, CelebrationKind } from "./fireworks-shows";

export type FireworksState = { unit: string; celebration: Celebration | null; kind: CelebrationKind };

export const fireworksStates = [
  { unit: "fireworks-confetti", celebration: null, kind: "push" },
  { unit: "fireworks-salute", celebration: "newYear", kind: "push" },
  { unit: "fireworks-ghost", celebration: "halloween", kind: "push" },
  { unit: "fireworks-holiday", celebration: "winterHolidays", kind: "merge" },
] as const satisfies readonly FireworksState[];

export const FIREWORKS_TEST_ID = "fireworks";
export const FIREWORKS_FROZEN_MS = 700;
export const FIREWORKS_SAMPLE_MS = [0, 60, 150, 300, 500, 700, 900, 1200, 1500, 1800, 2100, 2400];
