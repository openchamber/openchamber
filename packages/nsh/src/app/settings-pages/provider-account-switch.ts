import { batch, computed, effect, signal, untracked } from "nsh";
import type { Accessor } from "nsh";
import { z } from "zod";

import { nodeIdOfLocation } from "@/lib/locations/location";
import { loadDesktopSettings, updateDesktopSettings } from "@/lib/persistence";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { captureRuntimeInstance } from "@/lib/runtime-switch";

export type AccountSwitchTarget = { providerId: string; directory: string | null; runtime: string };

type Read = { enabled: boolean; legacy: boolean };

const answer = z.object({ enabled: z.boolean() });

const routeOf = (providerId: string) => `/api/config/provider-account-switch/${encodeURIComponent(providerId)}`;

async function readSwitch({ providerId, directory }: AccountSwitchTarget): Promise<Read> {
  const response = await runtimeFetch(routeOf(providerId), { directory });
  const routeMissing = response.status === 404 || response.status === 405
    || (response.ok && response.headers.get("content-type")?.startsWith("text/html"));
  if (routeMissing && !nodeIdOfLocation(directory)) {
    const settings = await loadDesktopSettings();
    if (!settings) throw new Error("Settings unavailable");
    return { enabled: settings.accountSwitchProviders?.includes(providerId) ?? false, legacy: true };
  }
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return { enabled: answer.parse(await response.json()).enabled, legacy: false };
}

async function writeSwitch({ providerId, directory }: AccountSwitchTarget, legacy: boolean, checked: boolean): Promise<boolean> {
  if (legacy) {
    const current = captureRuntimeInstance();
    const settings = await loadDesktopSettings();
    if (!current() || !settings) throw new Error("Settings unavailable");
    const providers = new Set(settings.accountSwitchProviders ?? []);
    if (checked) providers.add(providerId);
    else providers.delete(providerId);
    const saved = await updateDesktopSettings({ accountSwitchProviders: [...providers] });
    if (!saved.ok) throw new Error("Settings update failed");
    return checked;
  }
  const response = await runtimeFetch(routeOf(providerId), {
    directory,
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ enabled: checked }),
  });
  if (!response.ok) throw new Error(`HTTP ${response.status}`);
  return answer.parse(await response.json()).enabled;
}

export function providerAccountSwitch(target: Accessor<AccountSwitchTarget | null>) {
  const read = signal<Read | null>(null);
  const pending = signal(false);
  const error = signal(false);
  const key = computed(() => {
    const current = target();
    return current ? JSON.stringify([current.runtime, current.directory, current.providerId]) : null;
  });

  effect(() => {
    if (key() === null) return;
    const current = untracked(target);
    if (!current) return;
    let cancelled = false;
    untracked(() => batch(() => {
      read.set(null);
      pending.set(false);
      error.set(false);
    }));
    void untracked(() => readSwitch(current)).then(
      (value) => { if (!cancelled) read.set(value); },
      () => { if (!cancelled) error.set(true); },
    );
    return () => { cancelled = true; };
  });

  const change = async (checked: boolean) => {
    const current = target();
    const shown = key();
    const loaded = read();
    if (!current || !loaded || pending()) return;
    const live = () => untracked(key) === shown;
    batch(() => {
      pending.set(true);
      error.set(false);
    });
    try {
      const enabled = await writeSwitch(current, loaded.legacy, checked);
      if (live()) read.set({ ...loaded, enabled });
    } catch {
      if (live()) error.set(true);
    } finally {
      if (live()) pending.set(false);
    }
  };

  return () => ({
    enabled: read()?.enabled ?? null,
    pending: pending(),
    error: error(),
    onEnabledChange: (checked: boolean) => void change(checked),
  });
}
