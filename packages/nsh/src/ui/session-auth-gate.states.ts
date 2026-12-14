export type AuthStateKind = "shell" | "pending" | "locked" | "passkey-setup" | "passkey-use" | "tunnel" | "rate-default" | "rate-multiple" | "error" | "home" | "ready" | "expired";

type AuthState = { kind: AuthStateKind; width?: number; direction?: "rtl" };

export const AUTH_FRAME_HEIGHT = 360;
export const AUTH_FRAME_WIDTH = 440;
export const AUTH_CONTENT = "Workspace ready";
export const SESSION_AUTH_STATES: readonly AuthState[] = [
  { kind: "shell" },
  { kind: "pending" },
  { kind: "ready" },
  { kind: "locked" },
  { kind: "passkey-setup" },
  { kind: "passkey-use" },
  { kind: "tunnel", direction: "rtl", width: 280 },
  { kind: "rate-default" },
  { kind: "rate-multiple" },
  { kind: "error" },
  { kind: "home" },
  { kind: "expired" },
];

export const authID = (kind: AuthStateKind) => `session-auth-gate-${kind}`;
