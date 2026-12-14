import { computed, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";

import { fetchOpenCodeUpgradeStatus, runOpenCodeUpgrade } from "@/components/update/openCodeUpgrade";
import type { OpenCodeUpgradeStatus } from "@/components/update/openCodeUpgrade";
import { fetchReleaseNotes } from "@/components/update/releaseNotes";
import { useDesktopRemoteHostActive } from "@/hooks/useDesktopRemoteHostActive";
import { getDesktopUpdateChannel, isElectronShell, isVSCodeRuntime, isWebRuntime, setDesktopUpdateChannel } from "@/lib/desktop";
import { getDesktopAppVersion } from "@/lib/desktopNative";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { isCapacitorApp } from "@/lib/platform";
import type { UpdateInfo } from "@/lib/desktop";
import { getUpdateCheckErrorMessage } from "@/lib/updateCheckError";
import { installWebUpdate, waitForUpdateApplied } from "@/lib/web-update";
import { captureRuntimeInstance } from "@/lib/runtime-switch";
import { parseCanaryVersion } from "@/lib/updateChannel";
import type { UpdateChannel } from "@/lib/updateChannel";
import { reloadOpenCodeConfiguration } from "@/stores/useAgentsStore";
import { checkConnectedServerForUpdates, useUpdateStore } from "@/stores/useUpdateStore";

import { t } from "../../lib/i18n";
import { select } from "../../state/bind";
import { useHook } from "../../state/hooks/use-hook";
import { AboutSettings } from "../../ui/about-settings";
import type { AboutCodeUpgrade, AboutUpdate } from "../../ui/about-settings";

export type AboutServerInfo = {
  version: string | null;
  web: boolean;
  serviceUrls: { port: number | null; tunnelUrl: string | null } | null;
};
type OpenCodePhase = AboutCodeUpgrade["phase"];

function openCodeUpgrade(): Accessor<AboutCodeUpgrade> {
  const status = signal<OpenCodeUpgradeStatus | null>(null);
  const phase = signal<OpenCodePhase>({ kind: "idle" });
  const failed = t("opencodeUpdate.toast.failed.description");
  const refresh = async (): Promise<OpenCodeUpgradeStatus | null> => {
    try {
      const next = await fetchOpenCodeUpgradeStatus();
      status.set(next);
      return next;
    } catch {
      return null;
    }
  };
  void refresh();
  const upgrade = async () => {
    phase.set({ kind: "upgrading" });
    try {
      phase.set({ kind: "installed", version: await runOpenCodeUpgrade(failed) });
    } catch (error) {
      phase.set({ kind: "failed", error: error instanceof Error ? error.message : failed });
    }
  };
  const reload = async () => {
    await reloadOpenCodeConfiguration({ message: t("opencodeUpdate.toast.reload.message"), scopes: ["all"] }).catch(() => undefined);
    const next = await refresh();
    if (!next?.currentVersion) return;
    const current = untracked(phase);
    if (current.kind !== "installed") return;
    if (current.version && current.version.replace(/^v/, "") !== next.currentVersion) return;
    phase.set({ kind: "idle" });
  };
  return computed(() => ({ status: status(), phase: phase(), refresh: () => void refresh(), upgrade, reload }));
}

type WebUpdateState = "idle" | "updating" | "restarting" | "reconnecting" | "error" | "failed";
type WebUpdate = {
  webState: WebUpdateState;
  webError: string | null;
  unwritableDirectory?: string;
  stillRunningVersion?: string;
};

const IDLE_WEB_UPDATE: WebUpdate = { webState: "idle", webError: null };
const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

function webUpdate(info: Accessor<UpdateInfo | null>, onApplied: () => void) {
  const state = signal<WebUpdate>(IDLE_WEB_UPDATE);
  let run = 0;
  const start = async () => {
    const mine = ++run;
    const current = captureRuntimeInstance();
    const live = () => mine === run && current();
    const previousVersion = untracked(info)?.currentVersion;
    state.set({ webState: "updating", webError: null });
    const result = await installWebUpdate();
    if (!live()) return;
    if (!result.success) {
      state.set({ webState: "error", webError: result.error || t("updateDialog.error.updateFailed"), unwritableDirectory: result.unwritableDirectory ?? undefined });
      return;
    }
    if (result.autoRestart) {
      state.set({ webState: "restarting", webError: null });
      await pause(2000);
      if (!live()) return;
    }
    state.set({ webState: "reconnecting", webError: null });
    const applied = await waitForUpdateApplied(result.target, previousVersion);
    if (!live()) return;
    if (applied.status === "applied") {
      state.set(IDLE_WEB_UPDATE);
      onApplied();
    } else if (applied.status === "install-failed" || applied.status === "unchanged") {
      state.set({ webState: "failed", webError: null, stillRunningVersion: applied.currentVersion || previousVersion || "" });
    } else {
      state.set({ webState: "error", webError: applied.status === "failed" ? applied.error : t("updateDialog.error.takingLonger") });
    }
  };
  const reset = () => {
    run += 1;
    state.set(IDLE_WEB_UPDATE);
  };
  return { state, start, reset };
}

async function loadServerUpdateChannel(serverVersion: string): Promise<UpdateChannel | null> {
  const settings = await loadDesktopSettings();
  if (!settings) return null;
  return settings.serverUpdateChannel ?? (parseCanaryVersion(serverVersion) ? "canary" : "stable");
}

function connectedServerUpdate(enabled: Accessor<boolean>): Accessor<AboutUpdate> {
  const state = signal<Omit<AboutUpdate, "check">>({ info: null, checking: false, available: false, error: null });
  const check = async () => {
    if (!untracked(enabled)) return;
    state.update((current) => ({ ...current, checking: true, error: null }));
    try {
      const info = await checkConnectedServerForUpdates();
      state.set({ info, checking: false, available: info.available, error: null });
    } catch (error) {
      state.set({ info: null, checking: false, available: false, error: error instanceof Error ? getUpdateCheckErrorMessage(error) : String(error) });
    }
  };
  return computed(() => ({ ...state(), check }));
}

export function AboutPageHost(props: { testID?: string; isMobile: boolean; server: Accessor<AboutServerInfo>; onServerUpdated: () => void }) {
  const store = select(useUpdateStore, (state) => state);
  const isDesktopRemote = useHook(() => useDesktopRemoteHostActive());
  const desktopAppVersion = signal<string | null>(null);
  effect(() => {
    if (!isDesktopRemote()) return;
    let cancelled = false;
    void getDesktopAppVersion().then((version) => { if (!cancelled) desktopAppVersion.set(version); });
    return () => { cancelled = true; };
  });
  const channel = signal<UpdateChannel | null>(null);
  const isDesktopApp = () => !isCapacitorApp() && isElectronShell();
  const isNpmServer = () => !isCapacitorApp() && !isDesktopApp() && !isVSCodeRuntime() && isWebRuntime()
    && props.server().web && props.server().version !== null;
  effect(() => {
    const desktop = isDesktopApp();
    const npm = isNpmServer();
    const version = npm ? props.server().version ?? "" : "";
    channel.set(null);
    if (!desktop && !npm) return;
    const current = captureRuntimeInstance();
    let cancelled = false;
    void (desktop ? getDesktopUpdateChannel() : loadServerUpdateChannel(version)).then((next) => {
      if (!cancelled && current()) channel.set(next);
    }).catch(() => undefined);
    return () => { cancelled = true; };
  });
  const saveUpdateChannel = async (next: UpdateChannel) => {
    const desktop = isDesktopApp();
    if (!desktop && !isNpmServer()) return false;
    const current = captureRuntimeInstance();
    const stored = desktop
      ? await setDesktopUpdateChannel(next) === next
      : (await updateDesktopSettings({ serverUpdateChannel: next })).ok;
    if (stored && current()) channel.set(next);
    return stored;
  };
  const openCode = openCodeUpgrade();
  const serverUpdate = connectedServerUpdate(isDesktopRemote);
  const afterServerUpdate = () => {
    props.onServerUpdated();
    void untracked(store).checkForUpdates();
    void untracked(serverUpdate).check();
    untracked(openCode).refresh();
  };
  const mainWebUpdate = webUpdate(() => store().info, afterServerUpdate);
  const remoteWebUpdate = webUpdate(() => serverUpdate().info, afterServerUpdate);
  return () => {
    const update = store();
    return (
      <AboutSettings
        testID={props.testID}
        isMobile={props.isMobile}
        isDesktopRemote={isDesktopRemote()}
        openChamberVersion={props.server().version}
        instanceServiceUrls={props.server().serviceUrls}
        fetchReleaseNotes={fetchReleaseNotes}
        desktopAppVersion={desktopAppVersion()}
        update={{ info: update.info, checking: update.checking, available: update.available, error: update.error, check: async () => { await update.checkForUpdates(); } }}
        dialog={{
          downloading: update.downloading,
          downloaded: update.downloaded,
          installing: update.installing,
          idlePhase: update.idlePhase,
          idleReason: update.idleReason,
          idleRemainingMs: update.idleRemainingMs,
          progress: update.progress,
          runtimeType: update.runtimeType,
          onDownload: () => void update.downloadUpdate(),
          onRestart: () => void update.restartToUpdate(),
          onInstallWhenIdle: update.queueIdleInstall,
          onCancelIdleInstall: () => void update.cancelIdleInstall(),
          ...mainWebUpdate.state(),
          onWebUpdate: () => void mainWebUpdate.start(),
          onClosed: mainWebUpdate.reset,
        }}
        connectedServerUpdate={serverUpdate()}
        remoteDialog={{
          downloading: false,
          downloaded: false,
          progress: null,
          onDownload: () => undefined,
          onRestart: () => undefined,
          runtimeType: "web",
          ...remoteWebUpdate.state(),
          onWebUpdate: () => void remoteWebUpdate.start(),
          onClosed: remoteWebUpdate.reset,
        }}
        updateChannel={channel()}
        saveUpdateChannel={saveUpdateChannel}
        openCode={openCode()}
      />
    );
  };
}
