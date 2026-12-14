import type { DesktopBootOutcome } from "@/lib/desktopBoot";
import type { OpenCodeCompatibility } from "@/lib/opencode/compatibility";

import type { AppProps } from "./app";

type FixtureApp = Pick<AppProps, "desktop" | "bootView" | "bootInjectionStatus" | "isInitialized" | "serverUnavailable" | "initRetryExhausted" | "initializationRecovery" | "configUpdating"> & {
  outcome?: DesktopBootOutcome;
  incompatible?: OpenCodeCompatibility;
  vscode?: boolean;
  failure?: "serverUnreachable" | "openCodeUnavailable" | "loadAgents" | "unexpected";
  about?: boolean;
  memory?: boolean;
};

function state(name: string, props: FixtureApp, width = 900, direction: "ltr" | "rtl" = "ltr") {
  return { id: `app-${name}`, props, width, height: 640, direction };
}

const ready = { isInitialized: true };
const desktop = { desktop: true, bootInjectionStatus: "valid" } as const;
const recover = { initRetryExhausted: true };
const shell = state("shell", ready);
const remote = { hostId: "documentation", url: "https://documentation.example.test" };
export const appStates = [
  shell,
  state("uninitialized", {}),
  state("vscode", { vscode: true }),
  state("desktop-splash", { desktop: true, bootInjectionStatus: "not-injected" }),
  state("desktop-malformed", { desktop: true, bootInjectionStatus: "malformed" }),
  state("desktop-main", { ...desktop, ...ready, bootView: { screen: "main" }, outcome: { target: "local", status: "ok" } }),
  state("chooser", { ...desktop, bootView: { screen: "chooser" }, outcome: { target: null, status: "not-configured" } }),
  state("remote-only", { ...desktop, bootView: { screen: "chooser", localAvailable: false }, outcome: { target: null, status: "not-configured", localAvailable: false } }),
  state("local-unavailable", { ...desktop, bootView: { screen: "chooser" }, outcome: { target: "local", status: "unreachable" } }),
  state("remote-unreachable", { ...desktop, bootView: { screen: "recovery", variant: "remote-unreachable", ...remote }, outcome: { target: "remote", status: "unreachable", ...remote } }),
  state("remote-incompatible", { ...desktop, bootView: { screen: "recovery", variant: "remote-incompatible", ...remote }, outcome: { target: "remote", status: "incompatible", ...remote } }),
  state("remote-wrong-service", { ...desktop, bootView: { screen: "recovery", variant: "remote-wrong-service", ...remote }, outcome: { target: "remote", status: "wrong-service", ...remote } }),
  state("remote-missing", { ...desktop, bootView: { screen: "recovery", variant: "remote-missing", hostId: remote.hostId }, outcome: { target: "remote", status: "missing", hostId: remote.hostId } }),
  state("compatibility", {
    incompatible: { state: "incompatible", installation: "external", canInstall: false, version: "1.2.3", binary: null },
  }),
  state("diagnostics", { ...recover, initializationRecovery: {
    descriptionKey: "startup.initRecovery.openCodeUnavailable",
    diagnostics: { binary: "/workspace/bin/opencode", error: "The service closed before it accepted a connection." },
    failureMessage: "This stale client error is superseded.",
  } }),
  state("client-error", { ...recover, failure: "loadAgents", initializationRecovery: {
    descriptionKey: "startup.initRecovery.loadAgentsFailed", failureMessage: "The agent catalog did not respond.",
  } }),
  state("retry", { ...recover, initializationRecovery: { descriptionKey: "startup.initRecovery.unexpected" } }),
  state("older-server", { ...recover, initializationRecovery: { descriptionKey: "startup.initRecovery.unexpected", outdatedServerVersion: "1.9.3" } }),
  state("server-unavailable", { ...recover, serverUnavailable: true }),
  state("config-updating", { ...ready, configUpdating: true }),
  state("about", { ...ready, about: true }),
  state("memory", { ...ready, memory: true }),
  state("narrow", { ...recover }, 320),
  state("rtl", { ...recover, initializationRecovery: { descriptionKey: "startup.initRecovery.unexpected", failureMessage: "تعذر تحميل إعدادات مساحة العمل" } }, 420, "rtl"),
];

export function appFixtureState(id?: string | null) {
  return appStates.find((item) => item.id === (id ?? "app-diagnostics")) ?? shell;
}
