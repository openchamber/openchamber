import type { TunnelMode, TunnelSettingsHost, TunnelSettingsWrite, TunnelStartResponse, TunnelStatusResponse } from "./tunnel-settings";

export type TunnelFixtureState = {
  name: string;
  mode: TunnelMode;
  status?: Partial<TunnelStatusResponse>;
  provider?: "cloudflare" | "tailscale";
  failure?: "checking" | "network" | "http";
  recover?: boolean;
  failSave?: boolean;
  waitForRecovery?: boolean;
  dependencyMissing?: boolean;
  configPath?: string;
  start?: TunnelStartResponse;
  short?: boolean;
  rtl?: boolean;
};

const PRESET = { id: "preset-1", name: "staging-box", hostname: "oc-staging.example.test" };
const SECOND_PRESET = { id: "preset-2", name: "صندوق الاختبار", hostname: "oc-test.example.test" };
const QUICK_URL = "https://quick.example.test";
export const FIXTURE_LINK = `${QUICK_URL}/connect`;
const RUNNING_QUICK = { active: true, url: QUICK_URL, activeTunnelMode: "quick" } as const;
const RUNNING_SERVE = { active: true, url: "https://serve.example.test:8443", activeTunnelMode: "serve" } as const;
const START_LINK = { ok: true, url: QUICK_URL, connectUrl: FIXTURE_LINK, bootstrapExpiresAt: null };

export const tunnelSettingsStates: readonly TunnelFixtureState[] = [
  { name: "checking", mode: "quick", failure: "checking" },
  { name: "enterprise", mode: "quick", status: { enterpriseMode: true } },
  { name: "missing-dependency", mode: "quick", dependencyMissing: true },
  { name: "quick", mode: "quick", start: START_LINK },
  { name: "quick-starting", mode: "quick", start: { ok: false } },
  { name: "quick-expired-link", mode: "quick", start: { ...START_LINK, bootstrapExpiresAt: 1 } },
  { name: "quick-active", mode: "quick", status: RUNNING_QUICK },
  { name: "quick-replace", mode: "managed-local", status: RUNNING_QUICK },
  { name: "remote-empty", mode: "managed-remote" },
  { name: "remote-one", mode: "managed-remote", status: { managedRemoteTunnelPresets: [PRESET] }, short: true },
  { name: "remote-many", mode: "managed-remote", rtl: true, status: { localPort: 3001, managedRemoteTunnelPresets: [PRESET, SECOND_PRESET], managedRemoteTunnelTokenPresetIds: [PRESET.id] } },
  { name: "local-default", mode: "managed-local" },
  { name: "local-custom", mode: "managed-local", configPath: "/work/tunnel.yaml" },
  { name: "local-invalid", mode: "managed-local", configPath: "/work/tunnel.txt" },
  { name: "serve", mode: "serve", provider: "tailscale", status: RUNNING_SERVE },
  { name: "funnel", mode: "funnel", provider: "tailscale", start: { ok: false, error: "Approval needed", approvalUrl: "https://login.tailscale.example.test/approve" } },
  { name: "network-recovery", mode: "quick", failure: "network", recover: true, status: { ...RUNNING_QUICK, managedRemoteTunnelPresets: [PRESET] } },
  { name: "http-recovery", mode: "quick", failure: "http", recover: true, status: { managedRemoteTunnelPresets: [PRESET] } },
  { name: "recovery-gated", mode: "managed-local", failure: "network", recover: true, waitForRecovery: true },
  { name: "write-failed", mode: "quick", failure: "network", recover: true, failSave: true },
  { name: "unread", mode: "managed-remote", failure: "network" },
  { name: "sessions", mode: "quick", status: { activeSessions: [
    { sessionId: "active", mode: "quick", status: "active", createdAt: 1704089400000, lastSeenAt: 1704089400000, expiresAt: 4070938800000 },
    { sessionId: "expired", mode: "managed-remote", status: "inactive", inactiveReason: "expired", createdAt: 1704089400000, lastSeenAt: 1704089400000, expiresAt: 1704093000000 },
    { sessionId: "revoked", mode: "managed-local", status: "inactive", inactiveReason: "tunnel-revoked", createdAt: 1704089400000, lastSeenAt: 1704089400000, expiresAt: 4070938800000 },
    { sessionId: "inactive", mode: "funnel", status: "inactive", createdAt: 1704089400000, lastSeenAt: 1704089400000, expiresAt: 4070938800000 },
  ] } },
];

export const tunnelFixtureId = (name: string) => `tunnel-settings-${name}`;

export function tunnelFixtureGate() {
  let release = () => {};
  const promise = new Promise<void>((resolve) => { release = resolve; });
  return { promise, release };
}

export function fixtureTunnelHost(state: TunnelFixtureState, onWrite?: (payload: TunnelSettingsWrite) => void, recoveryGate?: Promise<void>): TunnelSettingsHost {
  let pendingFailure = state.failure;
  let settings: TunnelSettingsWrite = {
    tunnelMode: state.mode,
    tunnelProvider: state.provider ?? "cloudflare",
    tunnelHttpsPort: state.name === "serve" ? 8443 : undefined,
    managedLocalTunnelConfigPath: state.configPath,
  };
  let status: TunnelStatusResponse = { active: false, url: null, ...state.status, mode: state.mode };
  return {
    check: async (provider) => ({ available: !state.dependencyMissing, provider: provider ?? settings.tunnelProvider, dependency: "cloudflared", installCommand: "brew install cloudflared" }),
    status: async (signal) => {
      if (pendingFailure === "checking") return new Promise((_, reject) => signal?.addEventListener("abort", () => reject(signal.reason), { once: true }));
      if (pendingFailure) throw new Error(pendingFailure);
      await recoveryGate;
      return status;
    },
    providers: async () => [
      { provider: "cloudflare", modes: [{ key: "quick", label: "Quick" }, { key: "managed-remote", label: "Managed remote" }, { key: "managed-local", label: "Managed local" }] },
      { provider: "tailscale", modes: [{ key: "serve", label: "Serve", httpsPorts: [443, 8443] }, { key: "funnel", label: "Funnel", httpsPorts: [443, 8443, 10000] }] },
    ],
    start: async (request) => {
      if (state.name === "quick-starting") return new Promise(() => {});
      const result = state.start ?? { ok: true, url: QUICK_URL };
      if (result.ok) status = { ...status, active: true, activeTunnelMode: request.mode, url: result.url ?? null };
      return result;
    },
    stop: async () => {
      status = { ...status, active: false, activeTunnelMode: null, url: null };
    },
    readSettings: async () => settings,
    writeSettings: async (payload) => {
      onWrite?.(payload);
      if (state.recover) pendingFailure = undefined;
      if (state.failSave) return { ok: false };
      settings = { ...settings, ...payload };
      return { ok: true };
    },
  };
}
