import type { UpdateInfo } from "@/lib/desktop";
import type { AboutSettingsProps } from "./about-settings";

export const chamberVersion = "1.8.0";
export const codeVersion = "1.15.0";
export const offeredVersion = "1.9.0";
export const command = "openchamber update --service";
export const updateFailure = "The update server could not be reached.";
export const codeFailure = "The OpenCode installer returned an error.";

export const updateInfo: UpdateInfo = { available: true, currentVersion: chamberVersion, version: offeredVersion, releaseUrl: "https://example.test/releases/1.9.0" };

type RuntimeType = "web" | "desktop" | "mobile";
type State = {
  id: string;
  width: number;
  direction: "ltr" | "rtl";
  mobile: boolean;
  nativePlatform?: "ios" | "android";
  runtime: RuntimeType;
  info?: UpdateInfo;
  serverInfo?: UpdateInfo;
  installed?: string;
  checking?: boolean;
  error?: string;
  channel?: "stable" | "canary";
  codeAvailable?: string;
  codeUnsupported?: boolean;
  codePhase?: NonNullable<AboutSettingsProps["openCode"]>["phase"];
  initialDialog?: boolean;
};

const state = (id: string, options: Partial<State> = {}): State => ({
  id: `about-settings-${id}`, width: 680, direction: "ltr", mobile: false, runtime: "web", installed: chamberVersion, channel: "stable", ...options,
});

export const aboutSettingsStates = [
  state("base"),
  state("unknown-version", { installed: undefined, channel: undefined }),
  state("checking", { checking: true }),
  state("update", { info: updateInfo }),
  state("dialog", { info: updateInfo, initialDialog: true }),
  state("error", { error: updateFailure }),
  state("manual", { info: { ...updateInfo, installBlocked: "manual-install" } }),
  state("desktop-host-install", { info: { ...updateInfo, installBlocked: "desktop-host" } }),
  state("service-manager", { info: { ...updateInfo, installBlocked: "service-manager", updateCommand: command } }),
  state("opencode-too-old", { info: { ...updateInfo, installBlocked: "opencode-version", openCodeVersion: codeVersion, requiredOpenCodeVersion: "1.20.0" } }),
  state("code-update", { codeAvailable: "1.20.0" }),
  state("code-manual", { codeAvailable: "1.20.0", codeUnsupported: true }),
  state("code-upgrading", { codeAvailable: "1.20.0", codePhase: { kind: "upgrading" } }),
  state("code-installed", { codeAvailable: "1.20.0", codePhase: { kind: "installed", version: "1.20.0" } }),
  state("code-failed", { codeAvailable: "1.20.0", codePhase: { kind: "failed", error: codeFailure } }),
  state("desktop", { runtime: "desktop", channel: "stable" }),
  state("canary", { installed: "1.9.0-canary.20261201.1", info: { ...updateInfo, version: "1.9.0-canary.20261201.2" }, channel: "canary" }),
  state("remote", { runtime: "desktop", info: { ...updateInfo, currentVersion: "1.7.0" }, serverInfo: updateInfo }),
  state("narrow", { width: 320, mobile: true }),
  state("mobile-update", { width: 360, mobile: true, info: updateInfo }),
  state("ios", { width: 360, mobile: true, nativePlatform: "ios" }),
  state("android", { width: 360, mobile: true, nativePlatform: "android", runtime: "mobile", info: { ...updateInfo, downloadUrl: "https://example.test/app.apk" }, serverInfo: updateInfo, channel: undefined }),
  state("rtl", { direction: "rtl", info: updateInfo }),
];

export const aboutSettingsState = (id: string) => aboutSettingsStates.find((entry) => entry.id === id) ?? aboutSettingsStates[0];
