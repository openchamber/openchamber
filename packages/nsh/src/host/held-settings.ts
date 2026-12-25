import { loadDesktopSettings } from "@/lib/persistence";

import { heldAnswer } from "./held-answer";

export type LoadedSettings = NonNullable<Awaited<ReturnType<typeof loadDesktopSettings>>>;

export const heldSettings = heldAnswer<LoadedSettings>();

export async function readSettings(): Promise<LoadedSettings> {
  const settings = await loadDesktopSettings();
  if (!settings) throw new Error("Settings did not load");
  return settings;
}

const ABSENT_WHEN_CLEARED = [
  "opencodeBinary", "outboundProxyUrl", "useGlobalOpenCodeService",
  "defaultModel", "defaultVariant", "defaultAgent", "chatsDefaultModel", "chatsDefaultVariant", "chatsDefaultAgent",
  "smallModelUseDefault", "smallModelOverride", "smallModelVariant", "walkthroughModelOverride", "walkthroughModelVariant",
  "fallbackModel", "fallbackVariant",
  "pwaAppName", "pwaOrientation",
] as const;

export function withSynced(settings: LoadedSettings, synced: Partial<LoadedSettings>): LoadedSettings {
  const next = { ...settings, ...synced };
  for (const field of ABSENT_WHEN_CLEARED) if (!(field in synced)) delete next[field];
  return next;
}
