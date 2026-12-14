import type { OpenInApp } from "@/lib/openInApps";
import type { SshEditorOpenResult } from "@/lib/desktopSsh";

export const unit = "open-in-app-button";
export const directory = "/workspace/openchamber";
export const longAppLabel = "Visual Studio Code Insiders – OpenChamber Development Edition";
export const french = "fr";

export const nativeButtonClass = "size-6 items-center justify-center rounded-[7px] text-oc-quiet-icon hover:text-foreground";

export const fixtureApps: readonly OpenInApp[] = [
  { id: "finder", label: "Finder", appName: "Finder", icon: "finder" },
  { id: "terminal", label: "Terminal", appName: "Terminal", icon: "terminal-box" },
  { id: "vscode", label: "VS Code", appName: "Visual Studio Code", icon: "app-vscode" },
  { id: "vscode-insiders", label: longAppLabel, appName: "Visual Studio Code - Insiders", icon: "app-vscode" },
  { id: "zed", label: "Zed", appName: "Zed", icon: "app-zed" },
];

export const sshFailures = [
  "launch-failed", "instance-changed", "settings-mismatch", "unresolved", "unsupported",
] as const satisfies readonly Extract<SshEditorOpenResult, { opened: false }>["reason"][];

type Scene = {
  runtime: "local" | "ssh" | "web";
  availableApps: readonly OpenInApp[];
  selectedAppId: string;
  isCacheStale: boolean;
  isScanning?: boolean;
  menuOpen?: boolean;
  launchFallback?: boolean;
  copyFails?: boolean;
  notifications?: boolean;
  sshFailure?: typeof sshFailures[number];
};

type Frame = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  directory: string;
  foreignDisk?: boolean;
  scene?: Scene;
};

const local: Scene = {
  runtime: "local",
  availableApps: fixtureApps,
  selectedAppId: "vscode-insiders",
  isCacheStale: true,
};
const ssh: Scene = { ...local, runtime: "ssh", selectedAppId: "finder", isCacheStale: false };

function frame(name: string, overrides?: Partial<Frame>): Frame {
  return { id: `${unit}-${name}`, width: 320, direction: "ltr", directory, ...overrides };
}

export const openInAppButtonStates = [
  frame("base"),
  frame("narrow", { width: 160 }),
  frame("rtl", { direction: "rtl" }),
  frame("no-directory", { directory: "" }),
  frame("foreign-disk", { directory: "/nodes/0123456789ab/workspace/openchamber", foreignDisk: true }),
  frame("menu", { scene: { ...local, menuOpen: true } }),
  frame("menu-rtl", { direction: "rtl", scene: { ...local, menuOpen: true } }),
  frame("fresh", { scene: { ...local, isCacheStale: false, menuOpen: true } }),
  frame("scanning", { scene: { ...local, isScanning: true } }),
  frame("default-app", { scene: { ...local, selectedAppId: "missing" } }),
  frame("first-app", { scene: { ...local, selectedAppId: "missing", availableApps: fixtureApps.slice(2) } }),
  frame("empty", { scene: { ...local, availableApps: [] } }),
  frame("web", { scene: { ...local, runtime: "web" } }),
  frame("ssh", { scene: { ...ssh, menuOpen: true } }),
  frame("ssh-empty", { scene: { ...ssh, availableApps: fixtureApps.slice(0, 2) } }),
  frame("fallback", { scene: { ...local, launchFallback: true } }),
  frame("copy-success", { scene: { ...local, notifications: true } }),
  frame("copy-failure", { scene: { ...local, notifications: true, copyFails: true } }),
  ...sshFailures.map((sshFailure) => frame(`ssh-${sshFailure}`, { scene: { ...ssh, sshFailure, notifications: true } })),
];

export function resolveOpenInAppButtonFixture(state: string | undefined) {
  const active = openInAppButtonStates.find(({ id }) => id === state);
  return {
    frames: active ? [active] : openInAppButtonStates.filter((entry) => !entry.scene),
    scene: active?.scene ?? local,
  };
}
