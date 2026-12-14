import type { CelebrationOptions } from "./fireworks/fireworks-shows";

type FixtureOptions = Omit<CelebrationOptions, "origin">;

type FireworksProviderState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    celebration?: "halloween" | "newYear" | "valentines";
  };
  initialOptions?: FixtureOptions;
  options?: FixtureOptions;
  outsideProvider?: boolean;
  empty?: boolean;
  disabled?: boolean;
  triggerKey?: "gitView.branch.mergeDescription";
};

export const FIREWORKS_CONTEXT_LOCALE = "es";
export const FIREWORKS_CONTEXT_TRIGGER_KEY = "gitView.commit.push";
export const FIREWORKS_CONTEXT_DISMISS_KEY = "gitView.common.close";
export const FIREWORKS_CONTEXT_FRAME_HEIGHT = 68;

const initialOptions = { volleys: 5 };

export const fireworksContextStates: readonly FireworksProviderState[] = [
  { id: "fireworks-context-base", width: 380, direction: "ltr", props: {}, options: { kind: "merge" } },
  { id: "fireworks-context-confetti", width: 380, direction: "ltr", props: {}, initialOptions },
  { id: "fireworks-context-ghost", width: 380, direction: "ltr", props: { celebration: "halloween" }, initialOptions },
  { id: "fireworks-context-salute", width: 380, direction: "ltr", props: { celebration: "newYear" }, initialOptions },
  { id: "fireworks-context-holiday", width: 380, direction: "ltr", props: { celebration: "valentines" }, initialOptions },
  { id: "fireworks-context-outside", width: 380, direction: "ltr", props: {}, outsideProvider: true },
  { id: "fireworks-context-empty", width: 380, direction: "ltr", props: {}, empty: true },
  { id: "fireworks-context-narrow", width: 200, direction: "ltr", props: {}, disabled: true },
  {
    id: "fireworks-context-rtl",
    width: 480,
    direction: "rtl",
    props: {},
    triggerKey: "gitView.branch.mergeDescription",
  },
];
