import { cleanup, host, signal, Text, View } from "nsh";

import { switchRuntimeEndpoint } from "../../src/state/runtime-switch";
import { AuthShell, SessionAuthGate } from "../../src/ui/session-auth-gate";
import type { GateStatus, SessionAuthHost } from "../../src/ui/session-auth-gate";
import { AUTH_CONTENT, AUTH_FRAME_HEIGHT, AUTH_FRAME_WIDTH, authID, SESSION_AUTH_STATES } from "../../src/ui/session-auth-gate.states";
import type { AuthStateKind } from "../../src/ui/session-auth-gate.states";
import { probe } from "../probe";

function status(kind: AuthStateKind): GateStatus {
  if (kind === "tunnel") return { kind: "locked", tunnelLocked: true };
  if (kind === "rate-default") return { kind: "rate-limited" };
  if (kind === "rate-multiple") return { kind: "rate-limited", retryAfter: 121 };
  if (kind === "error") return { kind: "error" };
  if (kind === "ready" || kind === "expired" || kind === "home") return { kind: "authenticated" };
  return { kind: "locked" };
}

function Frame({ state }: { state: typeof SESSION_AUTH_STATES[number] }) {
  const { kind } = state;
  const id = authID(kind);
  const homeReady = signal(kind !== "home");
  const expired = signal(false);
  let expiryTimer: ReturnType<typeof setTimeout> | undefined;
  let resolveHome: (() => void) | undefined;
  let resolvePassword: ((status: GateStatus) => void) | undefined;
  const auth: SessionAuthHost = {
    checkStatus: async () => {
      probe(`${id}:checked`)();
      if (kind === "expired" && expiryTimer === undefined) expiryTimer = setTimeout(() => expired.set(true), 0);
      if (kind === "pending") return new Promise(() => undefined);
      return status(kind);
    },
    localWindowTrusted: () => kind === "error" && host.params.trusted === "true",
    sessionState: () => expired() ? "expired" : "ok",
    markAuthenticated: () => { expired.set(false); probe(`${id}:authenticated`)(); },
    homeReady,
    resolveHome: () => homeReady() ? Promise.resolve() : new Promise<void>((resolve) => { resolveHome = resolve; }),
    submitPassword: async (password, trust) => {
      probe(`${id}:submit:${password}:${trust}`)();
      if (password === "wrong") return { kind: "locked" };
      if (password === "wait") return new Promise((resolve) => { resolvePassword = resolve; });
      return { kind: "authenticated" };
    },
    supportsPasskeys: kind === "passkey-setup" || kind === "passkey-use",
    passkeyStatus: async () => ({ enabled: auth.supportsPasskeys === true, hasPasskeys: kind === "passkey-use" }),
    authenticatePasskey: (_, signal) => new Promise((_, reject) => signal.addEventListener("abort", () => reject(new Error("Aborted")), { once: true })),
    registerPasskey: async () => { probe(`${id}:registered`)(); },
  };
  cleanup(() => { if (expiryTimer !== undefined) clearTimeout(expiryTimer); });
  return (
    <View testID={`${id}-frame`} style={{ width: state.width ?? AUTH_FRAME_WIDTH, height: AUTH_FRAME_HEIGHT, direction: state.direction ?? "ltr" }}>
      {kind === "shell" ? <AuthShell testID={id}><Text>{AUTH_CONTENT}</Text></AuthShell> : (
        <SessionAuthGate auth={auth} testID={id}><Text testID={`${id}-child`}>{AUTH_CONTENT}</Text></SessionAuthGate>
      )}
      {host.params.only && kind === "home" ? (
        <View role="button" testID={`${id}-settle-home`} onPress={() => { homeReady.set(!homeReady()); if (homeReady()) resolveHome?.(); }}><Text>Resolve home</Text></View>
      ) : null}
      {host.params.only && kind === "locked" ? (
        <View role="button" testID={`${id}-change-host`} onPress={() => {
          switchRuntimeEndpoint({ apiBaseUrl: "https://second-host.example", runtimeKey: "second" });
          resolvePassword?.({ kind: "authenticated" });
        }}><Text>Change host</Text></View>
      ) : null}
    </View>
  );
}

export function AuthShellFixture() {
  return (
    <View testID="fixture" class="self-start items-start gap-3 bg-background p-4 text-foreground">
      {SESSION_AUTH_STATES.filter(({ kind }) => !host.params.only || kind === host.params.only).map((state) => <Frame state={state} />)}
    </View>
  );
}
