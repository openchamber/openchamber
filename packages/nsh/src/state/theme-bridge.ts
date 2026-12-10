import { colorScheme, computed, effect, setColorScheme, setTheme as setNativeTheme, signal, untracked } from "nsh";
import { z } from "zod";

import { adoptThemePreferencesForRuntime, resolveThemePreferencesForRuntime, resolveThemePreferencesFromSettingsSync, writeThemePreferencesForRuntime } from "@/contexts/theme-storage";
import type { SettingsSyncedDetail } from "@/lib/persistence";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { updateDesktopSettings } from "@/lib/persistence";
import { getDefaultTheme, themes } from "@/lib/theme/themes";
import type { Theme, ThemeMode } from "@/types/theme";
import { provide, provideToEveryHook } from "./hooks/use-hook";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "./runtime-switch";
import { THEME_FILE_URLS } from "./theme-files.generated";

type Preferences = { themeMode: ThemeMode; lightThemeId: string; darkThemeId: string };

const familyOf = (id: string) => id.replace(/-(light|dark)$/, "");

const drawable = themes.filter((theme) => THEME_FILE_URLS.has(familyOf(theme.metadata.id)));

const byId = (id: string, variant: "light" | "dark") => drawable.find((theme) => theme.metadata.id === id && theme.metadata.variant === variant);

const unavailable = (what: string) => Promise.reject(new Error(`${what}: NSH draws only the themes its theme codegen generated (theme/themes); custom themes need that step`));

const tokens = z.record(z.string(), z.union([z.string(), z.number()]));

const nativeTheme = z.object({ cssVars: z.object({ theme: tokens.optional(), light: tokens.optional(), dark: tokens.optional() }) });

async function loadFamily(family: string) {
  const url = THEME_FILE_URLS.get(family);
  if (!url) throw new Error(`no generated theme for ${family}`);
  const response = await fetch(url);
  if (!response.ok) throw new Error(`the ${family} theme did not load (${response.status})`);
  return nativeTheme.parse(await response.json());
}

export function bridgeThemes(): ThemeContextValue {
  const stored = resolveThemePreferencesForRuntime(getRuntimeKey());
  const preferences = signal<Preferences>({
    themeMode: stored.themeMode,
    lightThemeId: byId(stored.lightThemeId, "light")?.metadata.id ?? getDefaultTheme(false).metadata.id,
    darkThemeId: byId(stored.darkThemeId, "dark")?.metadata.id ?? getDefaultTheme(true).metadata.id,
  });

  const current = computed<Theme>(() => {
    const { themeMode, lightThemeId, darkThemeId } = preferences();
    const dark = themeMode === "system" ? colorScheme() === "dark" : themeMode === "dark";
    return (dark ? byId(darkThemeId, "dark") : byId(lightThemeId, "light")) ?? getDefaultTheme(dark);
  });

  const update = (next: (previous: Preferences) => Preferences) => {
    const previous = untracked(preferences);
    const changed = next(previous);
    if (changed === previous) return;
    preferences.set(changed);
    writeThemePreferencesForRuntime(getRuntimeKey(), changed);
    const theme = untracked(current);
    void updateDesktopSettings({
      themeId: theme.metadata.id,
      themeVariant: theme.metadata.variant === "light" ? "light" : "dark",
      useSystemTheme: changed.themeMode === "system",
      lightThemeId: changed.lightThemeId,
      darkThemeId: changed.darkThemeId,
    });
  };

  const adopt = (next: Preferences) => {
    const drawn = {
      themeMode: next.themeMode,
      lightThemeId: byId(next.lightThemeId, "light")?.metadata.id ?? untracked(preferences).lightThemeId,
      darkThemeId: byId(next.darkThemeId, "dark")?.metadata.id ?? untracked(preferences).darkThemeId,
    };
    const previous = untracked(preferences);
    if (drawn.themeMode !== previous.themeMode || drawn.lightThemeId !== previous.lightThemeId || drawn.darkThemeId !== previous.darkThemeId) preferences.set(drawn);
  };

  subscribeRuntimeEndpointChanged((detail) => {
    if (detail.runtimeKey === detail.previousRuntimeKey) return;
    adopt(adoptThemePreferencesForRuntime(detail.runtimeKey, untracked(preferences)));
  });

  addEventListener("openchamber:settings-synced", (event) => {
    if (!(event instanceof CustomEvent)) return;
    // SAFETY: packages/ui's dispatchSettingsSynced is the only sender of this event and sends a SettingsSyncedDetail.
    const detail = event.detail as SettingsSyncedDetail;
    const next = resolveThemePreferencesFromSettingsSync(detail, untracked(preferences), { activeVariant: untracked(current).metadata.variant === "light" ? "light" : "dark" });
    if (next) adopt(next);
  });

  let shownFamily: string | null = null;
  let latest = 0;
  effect(() => {
    const { themeMode } = preferences();
    const family = familyOf(current().metadata.id);
    untracked(() => {
      setColorScheme(themeMode);
      const load = ++latest;
      if (family === shownFamily) return;
      void loadFamily(family).then((theme) => {
        if (load !== latest) return;
        setNativeTheme(theme);
        shownFamily = family;
      }, (error: Error) => console.warn(`theme ${family} not applied: ${error.message}`));
    });
  });

  const value = computed<ThemeContextValue>(() => {
    const { themeMode, lightThemeId, darkThemeId } = preferences();
    const currentTheme = current();
    return {
      currentTheme,
      availableThemes: drawable,
      customThemeIds: [],
      customThemesLoading: false,
      setTheme: (themeId) => {
        const theme = drawable.find((candidate) => candidate.metadata.id === themeId);
        if (!theme) return;
        update((previous) => theme.metadata.variant === "dark"
          ? (previous.darkThemeId === themeId && previous.themeMode === "dark" ? previous : { ...previous, darkThemeId: themeId, themeMode: "dark" })
          : (previous.lightThemeId === themeId && previous.themeMode === "light" ? previous : { ...previous, lightThemeId: themeId, themeMode: "light" }));
      },
      reloadCustomThemes: async () => undefined,
      importTheme: () => unavailable("importTheme"),
      deleteImportedTheme: () => unavailable("deleteImportedTheme"),
      isSystemPreference: themeMode === "system",
      setSystemPreference: (use) => {
        const mode: ThemeMode = use ? "system" : currentTheme.metadata.variant === "dark" ? "dark" : "light";
        update((previous) => (previous.themeMode === mode ? previous : { ...previous, themeMode: mode }));
      },
      themeMode,
      setThemeMode: (mode) => update((previous) => (previous.themeMode === mode ? previous : { ...previous, themeMode: mode })),
      lightThemeId,
      darkThemeId,
      setLightThemePreference: (themeId) => {
        if (!byId(themeId, "light")) return;
        update((previous) => (previous.lightThemeId === themeId ? previous : { ...previous, lightThemeId: themeId }));
      },
      setDarkThemePreference: (themeId) => {
        if (!byId(themeId, "dark")) return;
        update((previous) => (previous.darkThemeId === themeId ? previous : { ...previous, darkThemeId: themeId }));
      },
    };
  });

  provideToEveryHook(provide(ThemeSystemContext, value));
  return untracked(value);
}
