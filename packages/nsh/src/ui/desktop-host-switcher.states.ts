import type { HostProbeResult } from "@/lib/desktopHosts";
import type { DesktopSshInstanceStatus } from "@/lib/desktopSsh";

export type DesktopHostSwitcherFixtureHost = {
  id: string;
  label: string;
  url: string;
  probe: HostProbeResult;
  ssh?: boolean;
  sshPhase?: DesktopSshInstanceStatus["phase"];
};

export const DESKTOP_HOST_SWITCHER_LOCAL_ORIGIN = "http://127.0.0.1:57123";

export const desktopHostSwitcherHosts: readonly DesktopHostSwitcherFixtureHost[] = [
  { id: "studio", label: "Studio Mac", url: "http://192.0.2.10:3000", probe: { status: "ok", latencyMs: 12 } },
  { id: "laptop", label: "Old laptop", url: "http://192.0.2.20:3000", probe: { status: "unreachable", latencyMs: 0 } },
  { id: "lab", label: "Лабораторний сервер з довгою назвою для перевірки обрізання", url: "http://192.0.2.30:3000", probe: { status: "auth", latencyMs: 40 } },
  { id: "build-box", label: "build-box", url: "http://127.0.0.1:41234", probe: { status: "ok", latencyMs: 3 }, ssh: true, sshPhase: "idle" },
  { id: "staging", label: "Staging", url: "http://192.0.2.40:3000", probe: { status: "update-recommended", latencyMs: 25 } },
  { id: "legacy", label: "Legacy server", url: "http://192.0.2.50:3000", probe: { status: "incompatible", latencyMs: 8 } },
  { id: "proxy", label: "Proxy", url: "http://192.0.2.60:3000", probe: { status: "wrong-service", latencyMs: 5 } },
  { id: "gpu", label: "gpu-node", url: "http://127.0.0.1:41235", probe: { status: "ok", latencyMs: 2 }, ssh: true, sshPhase: "ready" },
  { id: "ci", label: "ci-runner", url: "http://127.0.0.1:41236", probe: { status: "ok", latencyMs: 2 }, ssh: true, sshPhase: "error" },
];

export const DESKTOP_HOST_SWITCHER_UNREACHABLE_ID = "laptop";

export type DesktopHostSwitcherState = { id: string; width: number; direction: "ltr" | "rtl" };

export const desktopHostSwitcherStates: readonly DesktopHostSwitcherState[] = [
  { id: "desktop-host-switcher-embedded", width: 420, direction: "ltr" },
  { id: "desktop-host-switcher-narrow", width: 300, direction: "ltr" },
  { id: "desktop-host-switcher-rtl", width: 420, direction: "rtl" },
];
