import { batch, colorScheme, computed, effect, platform, registerFont, setColorScheme, setTheme as setNativeTheme, signal, untracked, type Accessor } from "nsh";
import { z } from "zod";

import { forgetCachedCustomTheme, isUnconfirmedCustomTheme, readCachedCustomThemes, writeCachedCustomThemes } from "@/contexts/customThemeCache";
import { adoptThemePreferencesForRuntime, resolveThemePreferencesForRuntime, resolveThemePreferencesFromSettingsSync, writeThemePreferencesForRuntime } from "@/contexts/theme-storage";
import { ThemeSystemContext, type ThemeContextValue } from "@/contexts/theme-system-context";
import { getSettingsReadRevision, updateDesktopSettings, type SettingsSyncedDetail } from "@/lib/persistence";
import { pageWindow } from "@/lib/pageWindow";
import { runtimeFetch } from "@/lib/runtime-fetch";
import { useEnterprisePolicyStore } from "@/stores/useEnterprisePolicyStore";
import { useRoutingStore } from "@/stores/useRoutingStore";
import { useUIStore } from "@/stores/useUIStore";
import { themeListSchema, themeSchema } from "@/lib/theme/definition";
import { ThemeImportError } from "@/lib/theme/importErrors";
import { isThemePackageSource, sendThemePackage, themePackageError } from "@/lib/theme/themePackage";
import { getDefaultTheme, themes } from "@/lib/theme/themes";
import { getSafeStorage } from "@/stores/utils/safeStorage";
import type { Theme, ThemeMode } from "@/types/theme";
import { provide, provideToEveryHook } from "./hooks/use-hook";
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from "./runtime-switch";
import { bindThemeBackdrop } from "./theme-backdrop";
import { mergeThemeLibrary } from "./theme-library";
import { select } from "./bind";
import { appFontSources, resolveAppFontTokens, type AppFontPreferences, type RegisteredFamilies } from "./theme-fonts";
import { fontLoaded } from "./loaded-fonts";
import { resolveThemeTokens } from "./theme-tokens";

type Preferences = { themeMode: ThemeMode; lightThemeId: string; darkThemeId: string };

const listAnswer = z.object({ themes: themeListSchema });
const importAnswer = z.object({ theme: themeSchema });
const deleteAnswer = z.object({ success: z.literal(true) });

const resolved = new WeakMap<Theme, Record<string, string>>();

function tokensFor(theme: Theme): Record<string, string> {
  const cached = resolved.get(theme);
  if (cached) return cached;
  const fallback = getDefaultTheme(theme.metadata.variant === "dark");
  const tokens = theme === fallback ? resolveThemeTokens(theme) : { ...tokensFor(fallback), ...resolveThemeTokens(theme) };
  resolved.set(theme, tokens);
  return tokens;
}

function keepPageSplash(themeMode: ThemeMode, light: string, dark: string): void {
  if (platform.os !== "web") return;
  try {
    const page = pageWindow().localStorage;
    page.setItem("themeMode", themeMode);
    page.setItem("splashBgLight", light);
    page.setItem("splashBgDark", dark);
  } catch {
    return;
  }
}

export function bridgeThemes(changed?: Accessor<unknown>): ThemeContextValue {
  const preferences = signal<Preferences>(resolveThemePreferencesForRuntime(getRuntimeKey()));
  const uiFont = select(useUIStore, (state) => state.uiFont);
  const monoFont = select(useUIStore, (state) => state.monoFont);
  const customUiFont = select(useUIStore, (state) => state.customUiFont);
  const customMonoFont = select(useUIStore, (state) => state.customMonoFont);
  const policyKnown = select(useEnterprisePolicyStore, (state) => state.status === "known");
  const policyEnterprise = select(useEnterprisePolicyStore, (state) => state.enterpriseMode);
  const routingEnterprise = select(useRoutingStore, (state) => state.enterpriseMode);
  const registeredFonts = new Set<string>();
  const registeredFamilies = signal<RegisteredFamilies>(new Map());
  const custom = signal<Theme[]>(readCachedCustomThemes(getRuntimeKey()));
  const loading = signal(false);
  const available = computed(() => mergeThemeLibrary(custom(), themes));
  const byId = (id: string, variant: "light" | "dark") => available().find((theme) => theme.metadata.id === id && theme.metadata.variant === variant);
  let runtime = new AbortController();
  let listRead: AbortController | undefined;
  let latestImport = 0;
  let listConfirmed = false;
  let requestedMissing = "";
  let waitingSync: { runtimeKey: string; readRevision: number; detail: SettingsSyncedDetail } | null = null;

  const resolve = (id: string, variant: "light" | "dark"): Theme => byId(id, variant)
    ?? available().find((theme) => theme.metadata.variant === variant && !isUnconfirmedCustomTheme(theme))
    ?? getDefaultTheme(variant === "dark");

  const current = computed<Theme>(() => {
    const { themeMode, lightThemeId, darkThemeId } = preferences();
    const dark = themeMode === "system" ? colorScheme() === "dark" : themeMode === "dark";
    return dark ? resolve(darkThemeId, "dark") : resolve(lightThemeId, "light");
  });

  const update = (next: (previous: Preferences) => Preferences) => {
    const previous = untracked(preferences);
    const changed = next(previous);
    if (changed === previous) return;
    waitingSync = null;
    preferences.set(changed);
    const { id: themeId, variant: themeVariant } = untracked(current).metadata;
    void updateDesktopSettings({
      themeId,
      themeVariant: themeVariant === "light" ? "light" : "dark",
      useSystemTheme: changed.themeMode === "system",
      lightThemeId: changed.lightThemeId,
      darkThemeId: changed.darkThemeId,
    });
  };

  const adopt = (next: Preferences) => {
    const previous = untracked(preferences);
    if (next.themeMode !== previous.themeMode || next.lightThemeId !== previous.lightThemeId || next.darkThemeId !== previous.darkThemeId) preferences.set(next);
  };

  const reloadCustomThemes = async () => {
    listRead?.abort();
    const read = new AbortController();
    listRead = read;
    loading.set(true);
    try {
      const response = await runtimeFetch("/api/config/themes", { signal: read.signal });
      if (!response.ok) return;
      const answer = listAnswer.parse(await response.json());
      if (read !== listRead) return;
      listConfirmed = true;
      custom.set(answer.themes);
    } catch {
      // Keep the last successful list when the hub is unavailable.
    } finally {
      if (read === listRead) {
        listRead = undefined;
        loading.set(false);
      }
    }
  };

  const setTheme = (theme: Theme) => {
    const id = theme.metadata.id;
    update((previous) => theme.metadata.variant === "dark"
      ? (previous.darkThemeId === id && previous.themeMode === "dark" ? previous : { ...previous, darkThemeId: id, themeMode: "dark" })
      : (previous.lightThemeId === id && previous.themeMode === "light" ? previous : { ...previous, lightThemeId: id, themeMode: "light" }));
  };

  const importTheme: ThemeContextValue["importTheme"] = async (source, { activate = true } = {}) => {
    const scope = runtime;
    const request = ++latestImport;
    const before = untracked(preferences);
    let theme: Theme;
    try {
      const packaged = isThemePackageSource(source);
      const response = packaged ? await sendThemePackage(source, scope.signal) : await runtimeFetch("/api/config/themes", {
        method: "POST",
        headers: { "Content-Type": "application/json", Accept: "application/json" },
        body: JSON.stringify({ theme: source }),
        signal: scope.signal,
      });
      if (!response.ok && packaged) throw await themePackageError(response);
      if (!response.ok) throw new ThemeImportError(response.status === 409 ? "conflict" : response.status === 413 ? "size" : "save");
      theme = importAnswer.parse(await response.json()).theme;
    } catch (error) {
      if (scope !== runtime) throw new ThemeImportError("connection");
      if (error instanceof ThemeImportError) throw error;
      throw new ThemeImportError("save");
    }
    if (scope !== runtime) throw new ThemeImportError("connection");
    batch(() => {
      custom.set([...untracked(custom).filter((item) => item.metadata.id !== theme.metadata.id), theme]);
      if (activate && request === latestImport && before === untracked(preferences)) setTheme(theme);
    });
    void reloadCustomThemes();
    return theme;
  };

  const deleteImportedTheme = async (id: string) => {
    if (!untracked(custom).some((theme) => theme.metadata.id === id)) throw new ThemeImportError("unsupported");
    const scope = runtime;
    const response = await runtimeFetch(`/api/config/themes/${encodeURIComponent(id)}`, { method: "DELETE", signal: scope.signal });
    if (!response.ok) throw new ThemeImportError("save");
    deleteAnswer.parse(await response.json());
    if (scope !== runtime) throw new ThemeImportError("connection");
    forgetCachedCustomTheme(getRuntimeKey(), id);
    batch(() => {
      custom.set(untracked(custom).filter((theme) => theme.metadata.id !== id));
      update((previous) => {
        if (previous.lightThemeId !== id && previous.darkThemeId !== id) return previous;
        return {
          ...previous,
          lightThemeId: previous.lightThemeId === id ? getDefaultTheme(false).metadata.id : previous.lightThemeId,
          darkThemeId: previous.darkThemeId === id ? getDefaultTheme(true).metadata.id : previous.darkThemeId,
        };
      });
    });
    void reloadCustomThemes();
  };

  subscribeRuntimeEndpointChanged((detail) => {
    const runtimeChanged = detail.runtimeKey !== detail.previousRuntimeKey;
    if (!runtimeChanged && detail.apiBaseUrl === detail.previousApiBaseUrl) return;
    runtime.abort();
    runtime = new AbortController();
    listRead?.abort();
    listRead = undefined;
    if (runtimeChanged) {
      listConfirmed = false;
      waitingSync = null;
    }
    batch(() => {
      if (runtimeChanged) custom.set(readCachedCustomThemes(detail.runtimeKey));
      loading.set(false);
      if (runtimeChanged) adopt(adoptThemePreferencesForRuntime(detail.runtimeKey, untracked(preferences)));
    });
    if (changed) void reloadCustomThemes();
  });

  if (changed) effect(() => {
    changed();
    untracked(() => void reloadCustomThemes());
  });

  const applySynced = (detail: SettingsSyncedDetail): boolean => {
    if (!detail.adoptTheme) return true;
    const { settings } = detail;
    const previous = untracked(preferences);
    const activeVariant = untracked(current).metadata.variant;
    const confirmed = untracked(available).filter((theme) => !isUnconfirmedCustomTheme(theme));
    const selectedTheme = confirmed.find((theme) => theme.metadata.id === settings.themeId);
    const followsSystem = settings.useSystemTheme ?? (previous.themeMode === "system");
    const pinned = settings.useSystemTheme === false;
    const variant = followsSystem
      ? untracked(colorScheme)
      : pinned ? selectedTheme?.metadata.variant ?? settings.themeVariant ?? activeVariant : activeVariant;
    const targetId = (pinned ? settings.themeId : undefined) ?? (variant === "dark" ? settings.darkThemeId : settings.lightThemeId);
    if (targetId && !confirmed.some((theme) => theme.metadata.id === targetId)) {
      waitingSync = { runtimeKey: getRuntimeKey(), readRevision: getSettingsReadRevision(), detail };
      return false;
    }
    waitingSync = null;
    const next = resolveThemePreferencesFromSettingsSync(detail, previous, { selectedTheme, activeVariant: variant });
    if (next) adopt(next);
    return true;
  };

  effect(() => {
    available();
    untracked(() => {
      const waiting = waitingSync;
      if (!waiting || waiting.runtimeKey !== getRuntimeKey()) return;
      if (waiting.readRevision === getSettingsReadRevision()) applySynced(waiting.detail);
      else waitingSync = null;
    });
  });

  addEventListener("openchamber:settings-synced", (event) => {
    if (!(event instanceof CustomEvent)) return;
    // SAFETY: packages/ui's dispatchSettingsSynced is the only sender of this event and sends a SettingsSyncedDetail.
    const detail = event.detail as SettingsSyncedDetail;
    if (applySynced(detail)) return;
    console.warn("Settings selected an unavailable theme; retaining the current theme until its file loads.");
    void reloadCustomThemes();
  });

  if (changed) effect(() => {
    if (loading()) return;
    const { lightThemeId, darkThemeId } = preferences();
    const missing = [lightThemeId, darkThemeId].filter((id) => !available().some((theme) => theme.metadata.id === id));
    const key = missing.length > 0 ? JSON.stringify([getRuntimeKey(), missing]) : "";
    if (key === requestedMissing) return;
    requestedMissing = key;
    if (key) untracked(() => void reloadCustomThemes());
  });

  effect(() => {
    const selected = preferences();
    const active = current().metadata;
    const light = resolve(selected.lightThemeId, "light").colors.surface;
    const dark = resolve(selected.darkThemeId, "dark").colors.surface;
    const confirmed = custom().filter((theme) => !isUnconfirmedCustomTheme(theme));
    untracked(() => {
      writeThemePreferencesForRuntime(getRuntimeKey(), selected);
      writeCachedCustomThemes(getRuntimeKey(), confirmed, [selected.lightThemeId, selected.darkThemeId], listConfirmed);
      const storage = getSafeStorage();
      keepPageSplash(selected.themeMode, light.background, dark.background);
      for (const [key, value] of [
        ["themeMode", selected.themeMode],
        ["lightThemeId", selected.lightThemeId],
        ["darkThemeId", selected.darkThemeId],
        ["useSystemTheme", String(selected.themeMode === "system")],
        ["selectedThemeId", active.id],
        ["selectedThemeVariant", active.variant === "light" ? "light" : "dark"],
        ["splashBgLight", light.background],
        ["splashFgLight", light.foreground],
        ["splashBgDark", dark.background],
        ["splashFgDark", dark.foreground],
      ] as const) storage.setItem(key, value);
    });
  });

  effect(() => {
    const { themeMode } = preferences();
    untracked(() => setColorScheme(themeMode));
  });

  effect(() => {
    const active = current();
    const fontPreferences: AppFontPreferences = {
      uiFont: uiFont(),
      monoFont: monoFont(),
      customUiFont: customUiFont(),
      customMonoFont: customMonoFont(),
    };
    const enterpriseMode = policyEnterprise() || routingEnterprise();
    for (const source of appFontSources(fontPreferences, { known: policyKnown(), enterpriseMode })) {
      if (registeredFonts.has(source.url)) continue;
      registeredFonts.add(source.url);
      void registerFont(source.url).then(({ family }) => {
        if (untracked(registeredFamilies).get(source.family) !== family) registeredFamilies.update((names) => new Map(names).set(source.family, family));
        fontLoaded();
      }).catch((cause: unknown) => {
        registeredFonts.delete(source.url);
        console.warn(`[fonts] could not load ${source.family}:`, cause);
      });
    }
    const fonts = resolveAppFontTokens(fontPreferences, enterpriseMode, registeredFamilies());
    untracked(() => setNativeTheme({ cssVars: { theme: { ...tokensFor(active), ...fonts } } }));
  });
  if (changed) bindThemeBackdrop(current);

  const value = computed<ThemeContextValue>(() => {
    const { themeMode, lightThemeId, darkThemeId } = preferences();
    const currentTheme = current();
    return {
      currentTheme,
      availableThemes: available(),
      customThemeIds: custom().map((theme) => theme.metadata.id),
      customThemesLoading: loading(),
      setTheme: (themeId) => {
        const theme = untracked(available).find((candidate) => candidate.metadata.id === themeId);
        if (theme) setTheme(theme);
      },
      reloadCustomThemes,
      importTheme,
      deleteImportedTheme,
      isSystemPreference: themeMode === "system",
      setSystemPreference: (use) => {
        const mode: ThemeMode = use ? "system" : untracked(current).metadata.variant;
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
