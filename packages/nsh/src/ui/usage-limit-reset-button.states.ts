import type { UsageLimitResetButtonProps } from "./usage-limit-reset-button";

export const RESET_UNIT = "usage-limit-reset-button";
export const RESET_EXPIRY = new Date(2032, 2, 9, 12, 30).getTime();
export const RESET_ERROR = "Unauthorized";
export const RESET_UNCONFIRMED = "Anthropic could not confirm the reset.";

export type UsageLimitResetButtonState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  outcome?: "pending" | "failed" | "unconfirmed";
  props: Pick<UsageLimitResetButtonProps, "provider" | "reset" | "account" | "machine">;
};

const defaults = {
  provider: { providerId: "claude", providerName: "Claude" },
  reset: { kind: "session", count: 1, spendable: true, expiresAt: null },
  account: "fixture-account",
  machine: null,
} satisfies UsageLimitResetButtonState["props"];

function state(
  name: string,
  reset: Partial<UsageLimitResetButtonState["props"]["reset"]> = {},
  options: Partial<Omit<UsageLimitResetButtonState, "id" | "props">> = {},
  props: Partial<Omit<UsageLimitResetButtonState["props"], "reset">> = {},
): UsageLimitResetButtonState {
  return {
    id: `${RESET_UNIT}-${name}`,
    width: 320,
    direction: "ltr",
    ...options,
    props: { ...defaults, ...props, reset: { ...defaults.reset, ...reset } },
  };
}

export const usageLimitResetButtonStates = [
  state("base"),
  state("weekly", { kind: "weekly", count: 2, expiresAt: RESET_EXPIRY }, {}, { machine: "a1b2c3d4e5f6" }),
  state("general", { kind: "general" }),
  state("model", { kind: "model", model: "Claude Opus" }),
  state("empty-model", { kind: "model", count: 0 }),
  state("disabled", { spendable: false, kind: "model", model: "Fable", count: 2, expiresAt: RESET_EXPIRY }),
  state("no-account", {}, {}, { account: "" }),
  state("pending-request", {}, { outcome: "pending" }),
  state("failed-request", { kind: "weekly" }, { outcome: "failed" }),
  state("unconfirmed-request", { kind: "model", model: "Fable" }, { outcome: "unconfirmed" }),
  state("narrow", { kind: "model", model: "Claude Opus Extended Thinking with the long context window" }, { width: 160 }),
  state("rtl", { kind: "model", model: "نموذج طويل للاستخدام مع نافذة السياق الموسّعة" }, { direction: "rtl" }),
];
