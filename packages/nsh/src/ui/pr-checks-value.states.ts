import type { PrChecks } from "@/components/chat/work-status/prChecks";

export type PrChecksValueState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: { checks: PrChecks };
};

export const prChecksValueStates: readonly PrChecksValueState[] = [
  { id: "pr-checks-value-failed", width: 320, direction: "ltr", props: { checks: { total: 9, success: 7, failure: 1, pending: 1 } } },
  { id: "pr-checks-value-running", width: 320, direction: "ltr", props: { checks: { total: 9, success: 8, failure: 0, pending: 1 } } },
  { id: "pr-checks-value-passed", width: 320, direction: "ltr", props: { checks: { total: 9, success: 9, failure: 0, pending: 0 } } },
  { id: "pr-checks-value-none-passed", width: 320, direction: "ltr", props: { checks: { total: 3, success: 0, failure: 3, pending: 0 } } },
  { id: "pr-checks-value-large", width: 320, direction: "ltr", props: { checks: { total: 1240, success: 1238, failure: 0, pending: 2 } } },
  { id: "pr-checks-value-narrow", width: 40, direction: "ltr", props: { checks: { total: 9, success: 7, failure: 1, pending: 1 } } },
  { id: "pr-checks-value-rtl", width: 320, direction: "rtl", props: { checks: { total: 9, success: 8, failure: 0, pending: 1 } } },
];
