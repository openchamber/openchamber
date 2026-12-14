import type { ClientAuthAPI, RelayHostStatus } from "@/lib/api/types";

export type RelayConflictNoticeState = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  status: "conflict" | "clear" | "pending" | "error";
  reset?: "pending" | "error" | "still-conflicted";
};

export const RELAY_NOTICE_LOCALE = "uk";

export const relayConflictNoticeStates: readonly RelayConflictNoticeState[] = [
  { id: "relay-conflict-notice-base", width: 640, direction: "ltr", status: "conflict" },
  { id: "relay-conflict-notice-clear", width: 640, direction: "ltr", status: "clear" },
  { id: "relay-conflict-notice-loading", width: 640, direction: "ltr", status: "pending" },
  { id: "relay-conflict-notice-status-error", width: 640, direction: "ltr", status: "error" },
  { id: "relay-conflict-notice-narrow", width: 320, direction: "ltr", status: "conflict" },
  { id: "relay-conflict-notice-rtl", width: 640, direction: "rtl", status: "conflict" },
  { id: "relay-conflict-notice-before-busy", width: 640, direction: "ltr", status: "conflict", reset: "pending" },
  { id: "relay-conflict-notice-before-failure", width: 640, direction: "ltr", status: "conflict", reset: "error" },
  { id: "relay-conflict-notice-before-retained", width: 640, direction: "ltr", status: "conflict", reset: "still-conflicted" },
];

export const relayConflictNoticeInteractionStates = {
  hover: "relay-conflict-notice-hovered",
  focus: "relay-conflict-notice-focused",
  open: "relay-conflict-notice-confirming",
  cancel: "relay-conflict-notice-cancelled",
  escape: "relay-conflict-notice-dismissed",
  keyboard: "relay-conflict-notice-keyboard",
  keyboardCancel: "relay-conflict-notice-keyboard-cancelled",
  busy: "relay-conflict-notice-busy",
  success: "relay-conflict-notice-resolved",
  retained: "relay-conflict-notice-reset-retains-conflict",
  failure: "relay-conflict-notice-reset-error",
} as const;

export function fixtureClientAuth(state: RelayConflictNoticeState, onRead?: () => void, onReset?: () => void): ClientAuthAPI {
  let reads = 0;
  let resolved = false;
  const unused = async (): Promise<never> => { throw new Error("Unexpected client auth call"); };
  const pending = () => new Promise<RelayHostStatus>(() => undefined);
  return {
    listClients: unused,
    createClient: unused,
    createPairingSession: unused,
    revokeClient: unused,
    setAgentsOff: unused,
    listPendingPairings: unused,
    cancelPairing: unused,
    getPairingTransports: unused,
    async getRelayHostStatus() {
      onRead?.();
      reads += 1;
      if (state.status === "pending") return pending();
      if (state.status === "error" && reads !== 2) throw new Error("Status unavailable");
      return { identityConflict: state.status !== "clear" && !resolved };
    },
    async resetRelayIdentity() {
      onReset?.();
      if (state.reset === "pending") return pending();
      if (state.reset === "error") throw new Error("Reset failed");
      if (state.reset === "still-conflicted") return { identityConflict: true };
      resolved = true;
      return { identityConflict: false };
    },
  };
}
