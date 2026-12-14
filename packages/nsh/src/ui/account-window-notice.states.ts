import type { AccountWindowAction } from "./account-window-notice";

export type AccountWindowNoticeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  props: {
    action: AccountWindowAction | null;
    name: string;
  };
};

const action = (state: AccountWindowAction["state"]): AccountWindowAction => ({ state });

export const accountWindowNoticeStates: readonly AccountWindowNoticeState[] = [
  { id: "account-window-notice-connecting", width: 320, direction: "ltr", props: { action: action({ machineId: "m1", phase: "connecting" }), name: "Studio Mac" } },
  { id: "account-window-notice-approval", width: 320, direction: "ltr", props: { action: action({ machineId: "m1", phase: "approval" }), name: "Studio Mac" } },
  { id: "account-window-notice-failed", width: 320, direction: "ltr", props: { action: action({ machineId: "m1", phase: "failed", problem: "failed" }), name: "Studio Mac" } },
  { id: "account-window-notice-refused", width: 320, direction: "ltr", props: { action: action({ machineId: "m1", phase: "failed", problem: "route_refused" }), name: "Studio Mac" } },
  { id: "account-window-notice-idle", width: 320, direction: "ltr", props: { action: action(null), name: "Studio Mac" } },
  { id: "account-window-notice-null", width: 320, direction: "ltr", props: { action: null, name: "Studio Mac" } },
  { id: "account-window-notice-narrow", width: 160, direction: "ltr", props: { action: action({ machineId: "m1", phase: "approval" }), name: "Studio Mac" } },
  { id: "account-window-notice-rtl", width: 320, direction: "rtl", props: { action: action({ machineId: "m1", phase: "connecting" }), name: "Studio Mac" } },
];
