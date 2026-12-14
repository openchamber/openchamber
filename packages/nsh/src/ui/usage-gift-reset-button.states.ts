import type { QuotaProviderId, UsageWindow } from "@/types";

export type UsageGiftResetButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { window: UsageWindow; providerId: QuotaProviderId; machine: string | null };
  outcome: "hold" | "success" | "error";
  pending: boolean;
  tooltipOpen: boolean;
  shown: boolean;
  fresh: boolean;
};

export const GIFT_RESET_FIXTURE_LOCALE = "ar";
export const GIFT_RESET_FIXTURE_ERROR = "The gift reset was already redeemed on another device.";
export const GIFT_RESET_FIXTURE_FRAME = { paddingTop: 64, paddingBottom: 16, paddingLeft: 240, paddingRight: 192, gap: 12 };

const fiveHours = 5 * 60 * 60;
const week = 7 * 24 * 60 * 60;
const future = new Date(2040, 0, 2, 13, 5).getTime();
const expired = new Date(2024, 0, 2, 13, 5).getTime();
const usedWindow = {
  usedPercent: 60,
  remainingPercent: 40,
  windowSeconds: fiveHours,
  resetAfterSeconds: null,
  resetAt: null,
  resetAtFormatted: null,
  resetAfterFormatted: null,
};

type Variant = Partial<Pick<UsageGiftResetButtonState, "width" | "direction" | "outcome" | "pending" | "tooltipOpen" | "shown" | "fresh">>;

function state(name: string, recordId: number, window: Partial<UsageWindow> = {}, variant: Variant = {}): UsageGiftResetButtonState {
  return {
    id: `usage-gift-reset-button-${name}`,
    width: 320,
    direction: "ltr",
    props: {
      providerId: "zai-coding-plan",
      machine: recordId === 1 ? null : "fixture-node",
      window: { ...usedWindow, giftReset: { recordId, expireAt: future, grantType: "fixture-grant" }, ...window },
    },
    outcome: "success",
    pending: false,
    tooltipOpen: false,
    shown: true,
    fresh: false,
    ...variant,
  };
}

export const usageGiftResetButtonStates = [
  state("base", 1, { remainingPercent: 94.49, usedPercent: 0 }, { outcome: "hold" }),
  state("empty", 2, { giftReset: null }, { shown: false }),
  state("unsupported-span", 3, { windowSeconds: 3600 }, { shown: false }),
  state("pending", 4, {}, { pending: true, outcome: "hold" }),
  state("fresh", 5, { remainingPercent: 94.5 }, { fresh: true }),
  state("success", 6, {
    windowSeconds: week,
    remainingPercent: null,
    usedPercent: 6,
    giftReset: { recordId: 6, expireAt: expired },
  }),
  state("error", 7, { remainingPercent: null, usedPercent: null }, { outcome: "error" }),
  state("narrow", 8, {}, { width: 84 }),
  state("rtl", 9, { remainingPercent: null, usedPercent: 5.5 }, { direction: "rtl", fresh: true, tooltipOpen: true }),
];
