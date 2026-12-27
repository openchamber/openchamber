import { cleanup, Clipboard, computed, effect, platform, signal, untracked, View } from "nsh";
import type { JSX } from "nsh";

import { startConnectionRecoveryWatch } from "@/components/connection/watchConnectionRecovery";
import { runCompatibilityCheck, takeCompatibilityCheck } from "@/components/update/openCodeCompatibilityCheck";
import { recoverOpenCode } from "@/lib/opencode/compatibility";
import { pageWindow } from "@/lib/pageWindow";
import { useServerAvailabilityStore } from "@/lib/serverAvailability";
import { fetchConnectedServerVersion, isServerBeforeOpenCode2 } from "@/lib/serverCompatibility";
import { fetchStartupDiagnostics, getInitRecoveryDescriptionKey, type StartupDiagnostics } from "@/lib/startupDiagnostics";
import type { UpdateInfo } from "@/lib/desktop";
import { useConfigStore } from "@/stores/useConfigStore";
import { checkConnectedServerForUpdates } from "@/stores/useUpdateStore";

import { openUrl } from "../../host/open-url";
import { status } from "../../sources/desktop-data";
import { bridgeTheme } from "../../state/app-bridges";
import { select } from "../../state/bind";
import { followNativeConnection } from "../../state/connection-bridge";
import { captureRuntimeInstance } from "../../state/runtime-switch";
import { previewConnectedProject } from "../../testbuild/TestBuild";
import { InitializationRecovery } from "../../ui/initialization-recovery";
import { OpenCodeCompatibilityGate } from "../../ui/open-code-compatibility-gate";
import { SessionAuthGate } from "../../ui/session-auth-gate";
import { webUpdate } from "../web-update";
import { followPageTitle } from "./page-title";
import { remoteSessionAuth } from "./remote-session-auth";
import { onAnotherServer } from "./server-connection";
import { followOpenCodeDefaults } from "./opencode-defaults";
import { ServerOutage } from "./server-outage";
import { initRetryExhausted, retryInitialization } from "./startup-initialization";
import { webSessionAuth } from "./web-session-auth";

const CATALOG_RETRY_MS = 2000;
const CATALOG_MAX_RETRIES = 15;
const DIAGNOSTICS_TIMEOUT_MS = 5000;

function retryCatalogs() {
  const missing = select(useConfigStore, (state) => state.isConnected && !(state.providersLoaded && state.agentsLoaded));
  effect(() => {
    if (!missing()) return;
    const attempt = async () => {
      const { providersLoaded, loadProviders, loadAgents } = useConfigStore.getState();
      if (!providersLoaded) await loadProviders({ source: "startupRecovery" });
      if (!useConfigStore.getState().agentsLoaded) await loadAgents({ source: "startupRecovery" });
    };
    const run = () => void attempt().catch(() => undefined);
    untracked(run);
    let retries = 0;
    const timer = setInterval(() => {
      retries += 1;
      if (retries >= CATALOG_MAX_RETRIES) clearInterval(timer);
      else run();
    }, CATALOG_RETRY_MS);
    return () => clearInterval(timer);
  });
}

function LiveInitializationRecovery() {
  const diagnostics = signal<StartupDiagnostics | null>(null);
  const outdatedServerVersion = signal<string | null>(null);
  const failure = select(useConfigStore, (state) => state.lastInitFailure);
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), DIAGNOSTICS_TIMEOUT_MS);
  const sameRuntime = captureRuntimeInstance();
  const current = () => !controller.signal.aborted && sameRuntime();
  cleanup(() => { clearTimeout(timeout); controller.abort(); });
  void fetchStartupDiagnostics(controller.signal).then((result) => { if (current()) diagnostics.set(result); }, () => undefined);
  void fetchConnectedServerVersion(controller.signal).then((version) => {
    if (current()) outdatedServerVersion.set(version && isServerBeforeOpenCode2(version) ? version : null);
  }, () => undefined);
  const offered = signal<UpdateInfo | null>(null);
  const restart = () => {
    if (platform.os === "ios" || platform.os === "android") void retryInitialization();
    else pageWindow().location.reload();
  };
  const install = webUpdate(offered, restart);
  const check = async () => {
    const info = await checkConnectedServerForUpdates();
    offered.set(info);
    return info;
  };
  return (
    <InitializationRecovery
      testID="init-recovery"
      recovery={{
        descriptionKey: getInitRecoveryDescriptionKey(diagnostics(), failure()),
        diagnostics: diagnostics(),
        failureMessage: failure()?.message ?? null,
        outdatedServerVersion: outdatedServerVersion(),
      }}
      retry={retryInitialization}
      serverUpdate={{
        checkConnectedServerForUpdates: check,
        webUpdate: {
          webState: install.state().webState,
          error: install.state().webError,
          unwritableDirectory: install.state().unwritableDirectory,
          stillRunningVersion: install.state().stillRunningVersion,
          onWebUpdate: () => void install.start(),
          onOpenExternal: (url) => void openUrl(url),
          onCopyCommand: async (command) => await Clipboard.writeText(command) !== "failed",
          onClosed: install.reset,
        },
      }}
    />
  );
}

function StartedApp(props: { children?: JSX.Element }) {
  followNativeConnection();
  followOpenCodeDefaults();
  retryCatalogs();
  if (platform.os === "web") {
    previewConnectedProject(untracked(status));
    followPageTitle();
  }
  const initialized = select(useConfigStore, (state) => state.isInitialized);
  const unavailable = select(useServerAvailabilityStore, (state) => state.unavailable !== null);
  const recovering = computed(() => initRetryExhausted() && !initialized() && !unavailable());
  return <>{() => recovering() ? <LiveInitializationRecovery /> : untracked(() => props.children)}</>;
}

export function ConnectedApp(props: { children?: JSX.Element }) {
  bridgeTheme();
  cleanup(startConnectionRecoveryWatch());
  const auth = platform.os === "web" ? webSessionAuth() : onAnotherServer() ? remoteSessionAuth() : null;
  return (
    <View class="relative flex-1">
      <View class="relative min-h-0 flex-1">
        {auth ? (
          <SessionAuthGate auth={auth} testID="session-auth">
            <OpenCodeCompatibilityGate host={{ takeCompatibilityCheck, runCompatibilityCheck, recoverOpenCode, reload: () => pageWindow().location.reload() }} testID="opencode-compatibility">
              <StartedApp>{props.children}</StartedApp>
            </OpenCodeCompatibilityGate>
          </SessionAuthGate>
        ) : <StartedApp>{props.children}</StartedApp>}
      </View>
      <ServerOutage />
    </View>
  );
}
