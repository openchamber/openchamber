import { cleanup, signal } from "nsh";
import type { Accessor } from "nsh";

import type { TerminalShellOption } from "@/lib/api/types";
import { loadGuestCatalog } from "@/lib/guests/load-catalog";
import { useGuestsStore } from "@/lib/guests/store";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import type { SettingsSyncedDetail } from "@/lib/persistence";
import { captureRuntimeInstance, getRuntimeKey, subscribeRuntimeEndpointChanged } from "@/lib/runtime-switch";
import { isConnectedToSharedOpenCodeService } from "@/lib/sharedOpenCodeService";
import { subscribeServerConnect } from "@/sync/server-connect";

import { heldAnswer } from "../../../host/held-answer";
import { afterPageShows } from "../../../host/open-reads";
import type { UserEnvironment } from "../../../ui/environment-variables-settings";
import type { OutboundProxySetting } from "../../../ui/outbound-proxy-settings";

const HEALTH_TIMEOUT_MS = 4_000;

type LoadedSettings = NonNullable<Awaited<ReturnType<typeof loadDesktopSettings>>>;

export const heldEnvironment = heldAnswer<UserEnvironment>();
export const heldShells = heldAnswer<TerminalShellOption[]>();
export const heldSettings = heldAnswer<LoadedSettings>();
const heldService = heldAnswer<boolean>();

const syncedSettings = (event: Event): SettingsSyncedDetail["settings"] | null => {
  if (!(event instanceof CustomEvent)) return null;
  const { settings }: SettingsSyncedDetail = event.detail;
  return settings;
};

window.addEventListener("openchamber:settings-synced", (event) => {
  const synced = syncedSettings(event);
  if (!synced) return;
  const { opencodeBinary, outboundProxyUrl, useGlobalOpenCodeService } = synced;
  heldSettings.change((settings) => ({ ...settings, ...synced, opencodeBinary, outboundProxyUrl, useGlobalOpenCodeService }));
});

export async function readSettings(): Promise<LoadedSettings> {
  const settings = await loadDesktopSettings();
  if (!settings) throw new Error("Settings did not load");
  return settings;
}

export function refreshGuestCatalog(): Promise<void> | void {
  const { status, runtimeKey } = useGuestsStore.getState();
  if (status !== "ready" || runtimeKey !== getRuntimeKey()) return loadGuestCatalog();
  afterPageShows(() => void loadGuestCatalog());
}

export function sharedServiceConnection(): (refreshKey?: number) => boolean {
  const connected = signal(false);
  let lastKey = 0;
  let left = false;
  let stop: (() => void) | undefined;
  const load = () => {
    if (left) return;
    stop?.();
    stop = heldService.follow(
      () => isConnectedToSharedOpenCodeService(AbortSignal.timeout(HEALTH_TIMEOUT_MS)),
      (value) => connected.set(value),
      () => {},
    );
  };
  load();
  window.addEventListener("focus", load);
  const stopConnect = subscribeServerConnect(load);
  cleanup(() => {
    left = true;
    stop?.();
    stopConnect();
    window.removeEventListener("focus", load);
  });
  return (refreshKey = 0) => {
    if (refreshKey > lastKey) {
      lastKey = refreshKey;
      queueMicrotask(load);
    }
    return connected();
  };
}

export function outboundProxy(): Accessor<OutboundProxySetting> {
  const proxy = signal<{ saved: string | null; draft: string }>({ saved: null, draft: "" });
  const loadFailed = signal(false);
  const saving = signal(false);
  let wasSynced = false;
  let lastSave = 0;
  let stop = () => {};
  const show = (url: string) => {
    const { saved, draft } = proxy();
    proxy.set({ saved: url, draft: draft === (saved ?? "") ? url : draft });
    loadFailed.set(false);
  };
  const synced = (event: Event) => {
    const settings = syncedSettings(event);
    if (!settings) return;
    wasSynced = true;
    show(settings.outboundProxyUrl ?? "");
  };
  window.addEventListener("openchamber:settings-synced", synced);
  const follow = () => {
    stop();
    wasSynced = false;
    proxy.set({ saved: null, draft: "" });
    loadFailed.set(false);
    lastSave += 1;
    saving.set(false);
    const failed = () => { if (!wasSynced) loadFailed.set(true); };
    stop = heldSettings.follow(readSettings, (settings) => {
      if (settings.outboundProxySupported === true) show(settings.outboundProxyUrl ?? "");
      else failed();
    }, failed);
  };
  follow();
  const stopRuntime = subscribeRuntimeEndpointChanged(follow);
  cleanup(() => {
    stop();
    stopRuntime();
    window.removeEventListener("openchamber:settings-synced", synced);
  });
  const save = async (value: string): Promise<boolean> => {
    const isCurrent = captureRuntimeInstance();
    lastSave += 1;
    const thisSave = lastSave;
    saving.set(true);
    try {
      const { ok } = await updateDesktopSettings({ outboundProxyUrl: value });
      if (!ok || !isCurrent()) return false;
      const url = value ? new URL(value).origin : "";
      proxy.set({ saved: url, draft: url });
      return true;
    } finally {
      if (thisSave === lastSave) saving.set(false);
    }
  };
  return () => ({
    ...proxy(),
    loadFailed: loadFailed(),
    saving: saving(),
    setDraft: (draft) => proxy.set({ ...proxy(), draft }),
    save,
  });
}
