import type { DesktopHost } from "@/lib/desktopHosts";
import type { DesktopSshInstance, DesktopSshInstanceStatus } from "@/lib/desktopSsh";

const relay: DesktopHost = {
  id: "paired", label: "Paired server", url: "relay://server-1",
  relay: { serverId: "server-1", relayUrl: "ws://127.0.0.1:1", hostEncPubJwk: { kty: "EC", crv: "P-256", x: "fixture" } },
  clientToken: "fixture-token", requestHeaders: { "X-Test": "fixture-value" },
};
const direct: DesktopHost = { id: "direct", label: "Build machine", url: "http://192.0.2.10:3000", apiUrl: "http://192.0.2.10:3000" };
export const sshFixture: DesktopSshInstance = {
  id: "ssh-fixture", nickname: "Build over SSH", sshCommand: "ssh build.example.test", connectionTimeoutSec: 30,
  remoteOpenchamber: { mode: "managed", keepRunning: false, bindHost: "127.0.0.1", installMethod: "auto", uploadBundleOverSsh: false },
  localForward: { bindHost: "127.0.0.1" }, auth: {}, portForwards: [],
};
export type RemoteInstancesState = {
  id: string; host: DesktopHost | null; width: number; direction: "ltr" | "rtl"; desktop: boolean; allow: boolean;
  locale?: "uk"; ssh?: DesktopSshInstanceStatus["phase"]; directError?: "wrong-service" | "incompatible";
};
const base: RemoteInstancesState = { id: "remote-direct", host: direct, width: 760, direction: "ltr", desktop: true, allow: true };
export const remoteInstancesStates: readonly RemoteInstancesState[] = [
  base,
  { ...base, id: "remote-empty", host: null },
  { ...base, id: "remote-web", host: null, desktop: false },
  { ...base, id: "remote-policy-off", host: null, desktop: false, allow: false },
  { ...base, id: "remote-relay", host: relay },
  { ...base, id: "remote-relay-lan", host: { ...relay, apiUrl: direct.apiUrl } },
  { ...base, id: "remote-wrong-service", directError: "wrong-service" },
  { ...base, id: "remote-incompatible", directError: "incompatible" },
  { ...base, id: "remote-ssh-idle", host: null, ssh: "idle" },
  { ...base, id: "remote-ssh-ready", host: null, ssh: "ready" },
  { ...base, id: "remote-ssh-error", host: null, ssh: "error" },
  { ...base, id: "remote-narrow", width: 390 },
  { ...base, id: "remote-rtl", direction: "rtl" },
  { ...base, id: "remote-uk", locale: "uk" },
];
export const remoteInstancesStateOf = (id: string | null) => remoteInstancesStates.find((state) => state.id === id) ?? base;
