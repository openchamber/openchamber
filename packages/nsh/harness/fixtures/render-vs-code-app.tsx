import { host, platform, signal, View } from "nsh";

import type { RuntimeAPIs } from "@/lib/api/types";

import { showLocale } from "../../src/lib/i18n";
import { Button } from "../../src/ui/button";
import { renderVSCodeApp } from "../../src/ui/render-vs-code-app";
import type { VSCodeEntryOptions } from "../../src/ui/render-vs-code-app";
import { DIRECTORY, entryState, UNIT, unsupported } from "../../src/ui/render-vs-code-app.states";
import { probe } from "../probe";

const noRuntime = () => { throw new Error("Fixture runtime operation unavailable"); };
const pending = () => new Promise<never>(() => undefined);

const apis: RuntimeAPIs = {
  runtime: { platform: "vscode", isDesktop: false, isVSCode: true },
  get terminal() { return noRuntime(); },
  get git() { return noRuntime(); },
  files: { listDirectory: async (directory) => ({ directory, entries: [] }), search: async () => [], createDirectory: async (path) => ({ success: false, path }) },
  settings: { load: pending, save: pending, restartOpenCode: async () => { probe("restart-opencode")(); return { restarted: true }; } },
  get permissions() { return noRuntime(); },
  notifications: { notifyAgentCompletion: async () => false },
  get sourceControl() { return noRuntime(); },
  vscode: { executeCommand: async () => undefined, openExternalUrl: async () => undefined },
};

export function RenderVSCodeAppFixture() {
  if (host.params.reportPlatform === "true") probe(`platform:${platform.os}`)();
  const state = entryState(String(host.params.unit ?? ""));
  const ready = signal(!state.locale);
  const mounted = signal(true);
  const outage = signal(state.outage ?? null);
  let connection: (() => void) | null = null;
  if (state.locale) void showLocale(state.locale).then(() => ready.set(true));
  const options: VSCodeEntryOptions = {
    testID: UNIT,
    app: { panelType: state.panelType ?? "settings", currentDirectory: DIRECTORY },
    host: {
      installPenDragRelay: () => { probe("install-pen")(); return probe("release-pen"); },
      initializePreferences: ({ logLabel }) => probe(`preferences:${logLabel}`)(),
      preloadMarkdownRenderer: probe("preload-markdown"),
      watchConnectionRecovery: () => { probe("watch-recovery")(); return probe("release-recovery"); },
      subscribeConnectionChange: (recheck) => { connection = recheck; return () => { connection = null; probe("release-connection")(); }; },
    },
    compatibility: {
      takeCompatibilityCheck: async () => { probe("initial-compatibility")(); return state.compatibility ?? pending(); },
      runCompatibilityCheck: async () => { probe("recheck-compatibility")(); return unsupported; },
      recoverOpenCode: async (action?: "install-v2" | "reconnect") => {
        probe(`recover:${action}`)();
        if (state.recovery === "pending") return pending();
        if (state.recovery === "failed") throw new Error("Fixture recovery failed");
        return { state: "incompatible", compatibility: state.compatibility ?? unsupported };
      },
      reload: probe("reload-root"),
    },
    outage: {
      get unavailable() { return outage(); },
      warm: state.warm,
      checking: state.checking,
      checkServerAvailability: async () => { probe("check-availability")(); outage.set(null); },
      buildDiagnosticLog: async () => "Fixture connection log",
    },
  };
  return () => ready() ? (
    <View testID="fixture" class="bg-background" style={{ width: state.width ?? 640, height: 460, direction: state.locale === "ar" ? "rtl" : "ltr" }}>
      {state.recheck ? (
        <View class="flex-row gap-2">
          <Button label="Connection changed" size="sm" testID={`${UNIT}-change`} onPress={() => connection?.()} />
          {host.params.scenario === "lifecycle" ? <Button label="Toggle root" size="sm" testID={`${UNIT}-toggle`} onPress={() => mounted.set(!mounted())} /> : null}
        </View>
      ) : null}
      <View class="min-h-0 flex-1">{mounted() ? renderVSCodeApp(apis, options) : null}</View>
    </View>
  ) : null;
}
