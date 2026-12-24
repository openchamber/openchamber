import React, {
  useEffect,
  useMemo,
  useCallback,
  useRef,
  useState,
} from 'react';
import { z } from 'zod';
import type { Theme, ThemeMode } from '@/types/theme';
import { isDesktopLocalOriginActive, isDesktopShell as detectDesktopShell, isVSCodeRuntime } from '@/lib/desktop';
import { isDesktopTransparentWindow } from '@/lib/desktopRuntime';
import { hasWindowSurfaceAlpha, opaqueWindowTheme } from '@/lib/theme/transparency';
import { setDesktopWindowTheme } from '@/lib/desktopNative';
import { CSSVariableGenerator } from '@/lib/theme/cssGenerator';
import { applyThemeBackgroundImage } from '@/lib/theme/themeBackground';
import { applyThemeLook } from '@/lib/theme/themeLook';
import { applyThemeFonts } from '@/lib/theme/themeFonts';
import { isThemePackageSource, sendThemePackage, themePackageError, type ThemePackageSource } from '@/lib/theme/themePackage';
import { type SettingsSyncedDetail, getSettingsReadRevision, updateDesktopSettings } from '@/lib/persistence';
import {
  themes,
  getThemeById,
  getDefaultTheme,
  DEFAULT_LIGHT_THEME_ID,
  DEFAULT_DARK_THEME_ID,
} from '@/lib/theme/themes';
import { withPrColors } from '@/lib/theme/themes/prColors';
import { ThemeSystemContext, type ThemeContextValue } from './theme-system-context';
import type { VSCodeThemePayload } from '@/lib/theme/vscode/adapter';
import { runtimeFetch } from '@/lib/runtime-fetch';
import { themeSchema, themeListSchema, type ThemeDefinition } from '@/lib/theme/definition';
import { ThemeImportError } from '@/lib/theme/importErrors';
import { getRuntimeKey, subscribeRuntimeEndpointChanged } from '@/lib/runtime-switch';
import { subscribeOpenchamberEvents } from '@/lib/openchamberEvents';
import { getSafeStorage } from '@/stores/utils/safeStorage';
import { forgetCachedCustomTheme, isUnconfirmedCustomTheme, readCachedCustomThemes, writeCachedCustomThemes } from './customThemeCache';
import {
  adoptThemePreferencesForRuntime,
  resolveThemePreferencesForRuntime,
  resolveThemePreferencesFromSettingsSync,
  resolveThemePreferencesFromStorageEvent,
  writeThemePreferencesForRuntime,
} from './theme-storage';

type ThemePreferences = {
  themeMode: ThemeMode;
  lightThemeId: string;
  darkThemeId: string;
};

const getInitialSystemPreference = (): boolean => {
  if (typeof window === 'undefined') {
    return true;
  }
  return window.matchMedia('(prefers-color-scheme: dark)').matches;
};

const DEFAULT_LIGHT_ID = DEFAULT_LIGHT_THEME_ID;
const DEFAULT_DARK_ID = DEFAULT_DARK_THEME_ID;

const fallbackThemeForVariant = (variant: 'light' | 'dark'): Theme =>
  getDefaultTheme(variant === 'dark');

const useIsomorphicLayoutEffect = typeof window !== 'undefined' ? React.useLayoutEffect : React.useEffect;

const suppressTransitionsForThemeSwitch = () => {
  if (typeof document === 'undefined') {
    return;
  }

  const root = document.documentElement;
  root.classList.add('oc-theme-switching');

  const frame = window.requestAnimationFrame(() => {
    window.requestAnimationFrame(() => {
      root.classList.remove('oc-theme-switching');
    });
  });

  return () => {
    window.cancelAnimationFrame(frame);
    root.classList.remove('oc-theme-switching');
  };
};

const buildInitialPreferences = (defaultThemeId?: string): ThemePreferences => {
  let lightThemeId: string = DEFAULT_LIGHT_ID;
  let darkThemeId: string = DEFAULT_DARK_ID;
  let themeMode: ThemeMode = 'system';

  if (typeof window !== 'undefined') {
    const resolvedPreferences = resolveThemePreferencesForRuntime(getRuntimeKey());
    themeMode = resolvedPreferences.themeMode;
    lightThemeId = resolvedPreferences.lightThemeId;
    darkThemeId = resolvedPreferences.darkThemeId;
  }

  if (defaultThemeId) {
    const defaultTheme = getThemeById(defaultThemeId);
    if (defaultTheme) {
      if (defaultTheme.metadata.variant === 'light') {
        lightThemeId = defaultTheme.metadata.id;
      } else {
        darkThemeId = defaultTheme.metadata.id;
      }
    }
  }

  return {
    themeMode,
    lightThemeId,
    darkThemeId,
  };
};

interface ThemeSystemProviderProps {
  children: React.ReactNode;
  defaultThemeId?: string;
}

export function ThemeSystemProvider({ children, defaultThemeId }: ThemeSystemProviderProps) {
  const cssGenerator = useMemo(() => new CSSVariableGenerator(), []);
  const [preferences, setPreferences] = useState<ThemePreferences>(() => buildInitialPreferences(defaultThemeId));
  const [systemPrefersDark, setSystemPrefersDark] = useState<boolean>(() => getInitialSystemPreference());
  const [customThemes, setCustomThemes] = useState<Theme[]>(() => (isVSCodeRuntime() ? [] : readCachedCustomThemes(getRuntimeKey())));
  const [developmentThemes, setDevelopmentThemes] = useState<Theme[]>([]);
  const [customThemesConfirmed, setCustomThemesConfirmed] = useState(false);
  const [customThemesLoading, setCustomThemesLoading] = useState(false);
  const [vscodeTheme, setVSCodeTheme] = useState<Theme | null>(() => {
    if (typeof window === 'undefined' || !isVSCodeRuntime()) {
      return null;
    }
    const existing = (window as unknown as { __OPENCHAMBER_VSCODE_THEME__?: Theme }).__OPENCHAMBER_VSCODE_THEME__;
    return existing || null;
  });
  const isVSCode = useMemo(() => isVSCodeRuntime(), []);
  const isDesktopShell = useMemo(() => detectDesktopShell(), []);
  const customThemesRequestRef = useRef(0);
  const themeImportRequestRef = useRef(0);
  const themeRuntimeGenerationRef = useRef(0);
  const missingThemeReloadRef = useRef('');
  const themeWriteIntentRef = useRef(false);
  const pendingSettingsThemeRef = useRef<{ runtimeKey: string; readRevision: number; detail: SettingsSyncedDetail } | null>(null);

  const availableThemes = useMemo(() => {
    const merged: Theme[] = [];
    const seen = new Set<string>();

    const add = (theme: Theme) => {
      const id = theme.metadata.id;
      if (seen.has(id)) return;
      seen.add(id);
      merged.push(theme);
    };

    if (isVSCode && vscodeTheme) {
      add(vscodeTheme);
    }

    customThemes.forEach(add);
    developmentThemes.forEach(add);
    themes.forEach(add);

    return merged;
  }, [customThemes, developmentThemes, isVSCode, vscodeTheme]);

  useEffect(() => {
    const handleThemeHmr = (event: Event) => {
      const parsedTheme = themeSchema.safeParse((event as CustomEvent<unknown>).detail);
      if (!parsedTheme.success) return;
      const theme = parsedTheme.data;

      const nextTheme = withPrColors(theme);
      setDevelopmentThemes((previous) => {
        const index = previous.findIndex((candidate) => candidate.metadata.id === nextTheme.metadata.id);
        if (index < 0) return [...previous, nextTheme];
        const next = [...previous];
        next[index] = nextTheme;
        return next;
      });
    };

    window.addEventListener('openchamber:theme-hmr', handleThemeHmr);
    return () => window.removeEventListener('openchamber:theme-hmr', handleThemeHmr);
  }, []);

  const getThemeByIdFromAvailable = useCallback(
    (themeId: string): Theme | undefined => availableThemes.find((theme) => theme.metadata.id === themeId),
    [availableThemes],
  );

  const ensureThemeById = useCallback(
    (themeId: string, variant: 'light' | 'dark'): Theme => {
      const theme = getThemeByIdFromAvailable(themeId);
      if (theme && theme.metadata.variant === variant) {
        return theme;
      }

      const fallback = availableThemes.find((candidate) => candidate.metadata.variant === variant && !isUnconfirmedCustomTheme(candidate));
      return fallback ?? fallbackThemeForVariant(variant);
    },
    [availableThemes, getThemeByIdFromAvailable],
  );

  const selectedTheme = useMemo(() => {
    if (isVSCode && vscodeTheme) {
      return vscodeTheme;
    }
    if (preferences.themeMode === 'light') {
      return ensureThemeById(preferences.lightThemeId, 'light');
    }
    if (preferences.themeMode === 'dark') {
      return ensureThemeById(preferences.darkThemeId, 'dark');
    }
    return systemPrefersDark
      ? ensureThemeById(preferences.darkThemeId, 'dark')
      : ensureThemeById(preferences.lightThemeId, 'light');
  }, [ensureThemeById, isVSCode, preferences, systemPrefersDark, vscodeTheme]);

  const translucentWindow = !isVSCode && isDesktopTransparentWindow() && hasWindowSurfaceAlpha(selectedTheme);
  const currentTheme = useMemo(() => (
    translucentWindow ? opaqueWindowTheme(selectedTheme) : selectedTheme
  ), [translucentWindow, selectedTheme]);

  const reloadCustomThemes = useCallback(async () => {
    if (typeof window === 'undefined' || isVSCode) {
      return;
    }

    const runtimeKey = getRuntimeKey();
    const request = ++customThemesRequestRef.current;
    setCustomThemesLoading(true);
    try {
      const res = await runtimeFetch('/api/config/themes', {
        method: 'GET',
        credentials: isDesktopLocalOriginActive() ? 'omit' : 'include',
        headers: {
          Accept: 'application/json',
        },
      });

      if (res.status === 401) {
        return;
      }

      if (!res.ok) {
        return;
      }

      const payload = await res.json();
      if (request !== customThemesRequestRef.current || runtimeKey !== getRuntimeKey()) return;
      const normalized = themeListSchema.parse(payload?.themes);
      setCustomThemesConfirmed(true);
      setCustomThemes(normalized);
    } catch {
      // ignore
    } finally {
      if (request === customThemesRequestRef.current && runtimeKey === getRuntimeKey()) {
        setCustomThemesLoading(false);
      }
    }
  }, [isVSCode]);

  useEffect(() => {
    void reloadCustomThemes();
  }, [reloadCustomThemes]);

  useEffect(() => {
    if (isVSCode) return;
    return subscribeOpenchamberEvents((event) => {
      if (event.type === 'themes-changed' || event.type === 'event-stream-ready') void reloadCustomThemes();
    });
  }, [isVSCode, reloadCustomThemes]);

  useEffect(() => {
    if (isVSCode || customThemesLoading) return;
    const missing = [preferences.lightThemeId, preferences.darkThemeId]
      .filter((id) => !availableThemes.some((theme) => theme.metadata.id === id));
    if (!missing.length) {
      missingThemeReloadRef.current = '';
      return;
    }
    const key = JSON.stringify([getRuntimeKey(), missing]);
    if (missingThemeReloadRef.current === key) return;
    missingThemeReloadRef.current = key;
    void reloadCustomThemes();
  }, [availableThemes, customThemesLoading, isVSCode, preferences.lightThemeId, preferences.darkThemeId, reloadCustomThemes]);

  useEffect(() => subscribeRuntimeEndpointChanged((detail) => {
    if (detail.runtimeKey === detail.previousRuntimeKey || isVSCode) return;
    themeWriteIntentRef.current = false;
    pendingSettingsThemeRef.current = null;
    customThemesRequestRef.current += 1;
    themeRuntimeGenerationRef.current += 1;
    setCustomThemesConfirmed(false);
    setCustomThemes(readCachedCustomThemes(detail.runtimeKey));
    setCustomThemesLoading(false);
    setPreferences((prev) => adoptThemePreferencesForRuntime(detail.runtimeKey, prev));
    void reloadCustomThemes();
  }), [isVSCode, reloadCustomThemes]);

  useEffect(() => {
    if (!isVSCode) {
      return;
    }

    const applyVSCodeTheme = (theme: Theme) => {
      setVSCodeTheme(theme);
    };

    const handleThemeEvent = (event: Event) => {
      const detail = (event as CustomEvent<VSCodeThemePayload>).detail;
      if (detail?.theme) {
        applyVSCodeTheme(detail.theme);
      }
    };

    const existing = (window as unknown as { __OPENCHAMBER_VSCODE_THEME__?: Theme }).__OPENCHAMBER_VSCODE_THEME__;
    if (existing) {
      applyVSCodeTheme(existing);
    }

    window.addEventListener('openchamber:vscode-theme', handleThemeEvent as EventListener);
    return () => window.removeEventListener('openchamber:vscode-theme', handleThemeEvent as EventListener);
  }, [isVSCode]);

  const updateBrowserChrome = useCallback((theme: Theme) => {
    if (typeof document === 'undefined') {
      return;
    }
    const chromeColor = theme.colors.surface.background;

    document.body.style.backgroundColor = chromeColor;

    let metaThemeColor = document.querySelector('meta[name="theme-color"]') as HTMLMetaElement;
    if (!metaThemeColor) {
      metaThemeColor = document.createElement('meta');
      metaThemeColor.setAttribute('name', 'theme-color');
      document.head.appendChild(metaThemeColor);
    }
    metaThemeColor.setAttribute('content', chromeColor);

    const mediaQuery =
      theme.metadata.variant === 'dark'
        ? '(prefers-color-scheme: dark)'
        : '(prefers-color-scheme: light)';
    let metaThemeColorMedia = document.querySelector(
      `meta[name="theme-color"][media="${mediaQuery}"]`,
    ) as HTMLMetaElement;
    if (!metaThemeColorMedia) {
      metaThemeColorMedia = document.createElement('meta');
      metaThemeColorMedia.setAttribute('name', 'theme-color');
      metaThemeColorMedia.setAttribute('media', mediaQuery);
      document.head.appendChild(metaThemeColorMedia);
    }
    metaThemeColorMedia.setAttribute('content', chromeColor);
  }, []);

  const applyVSCodeRuntimeClass = useCallback((enabled: boolean) => {
    if (typeof document === 'undefined') {
      return;
    }
    document.documentElement.classList.toggle('vscode-runtime', enabled);
  }, []);

  useIsomorphicLayoutEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const restoreTransitions = suppressTransitionsForThemeSwitch();
    cssGenerator.apply(currentTheme, translucentWindow);
    applyThemeLook(currentTheme, (theme) => cssGenerator.generate(theme));
    applyThemeBackgroundImage(currentTheme, getRuntimeKey());
    applyThemeFonts(currentTheme, getRuntimeKey());
    applyVSCodeRuntimeClass(isVSCode);
    updateBrowserChrome(currentTheme);

    const root = document.documentElement;
    root.classList.remove('light', 'dark');
    root.classList.add(currentTheme.metadata.variant);
    root.style.setProperty('color-scheme', currentTheme.metadata.variant);

    return restoreTransitions;
  }, [applyVSCodeRuntimeClass, translucentWindow, cssGenerator, currentTheme, isVSCode, updateBrowserChrome]);

  useEffect(() => {
    if (preferences.themeMode !== 'system' || typeof window === 'undefined') {
      return;
    }

    const mediaQuery = window.matchMedia('(prefers-color-scheme: dark)');
    const handleChange = (event: MediaQueryListEvent) => {
      setSystemPrefersDark(event.matches);
    };

    setSystemPrefersDark(mediaQuery.matches);
    mediaQuery.addEventListener('change', handleChange);
    return () => mediaQuery.removeEventListener('change', handleChange);
  }, [preferences.themeMode]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    writeThemePreferencesForRuntime(getRuntimeKey(), {
      themeMode: preferences.themeMode,
      lightThemeId: preferences.lightThemeId,
      darkThemeId: preferences.darkThemeId,
    });
    if (!isVSCode) {
      const confirmedThemes = customThemes.filter((theme) => !isUnconfirmedCustomTheme(theme));
      writeCachedCustomThemes(getRuntimeKey(), confirmedThemes, [preferences.lightThemeId, preferences.darkThemeId], customThemesConfirmed);
    }

    const lightTheme = ensureThemeById(preferences.lightThemeId, 'light');
    const darkTheme = ensureThemeById(preferences.darkThemeId, 'dark');
    const storage = getSafeStorage();
    for (const [key, value] of [
      ['themeMode', preferences.themeMode],
      ['lightThemeId', preferences.lightThemeId],
      ['darkThemeId', preferences.darkThemeId],
      ['useSystemTheme', String(preferences.themeMode === 'system')],
      ['selectedThemeId', currentTheme.metadata.id],
      ['selectedThemeVariant', currentTheme.metadata.variant === 'light' ? 'light' : 'dark'],
      ['splashBgLight', lightTheme.colors.surface.background],
      ['splashFgLight', lightTheme.colors.surface.foreground],
      ['splashBgDark', darkTheme.colors.surface.background],
      ['splashFgDark', darkTheme.colors.surface.foreground],
    ] as const) storage.setItem(key, value);
  }, [preferences, currentTheme, ensureThemeById, customThemes, customThemesConfirmed, isVSCode]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }

    const handleStorage = (event: StorageEvent) => {
      if (event.storageArea !== window.localStorage) {
        return;
      }

      setPreferences((prev) => {
        const next = resolveThemePreferencesFromStorageEvent(event.key, getRuntimeKey(), prev);
        if (next) pendingSettingsThemeRef.current = null;
        return next ?? prev;
      });
    };

    window.addEventListener('storage', handleStorage);
    return () => window.removeEventListener('storage', handleStorage);
  }, []);

  useEffect(() => {
    if (!themeWriteIntentRef.current) {
      return;
    }
    themeWriteIntentRef.current = false;

    void updateDesktopSettings({
      themeId: currentTheme.metadata.id,
      themeVariant: currentTheme.metadata.variant === 'light' ? 'light' : 'dark',
      useSystemTheme: preferences.themeMode === 'system',
      lightThemeId: preferences.lightThemeId,
      darkThemeId: preferences.darkThemeId,
    });
  }, [currentTheme.metadata.id, currentTheme.metadata.variant, preferences.themeMode, preferences.lightThemeId, preferences.darkThemeId]);

  useEffect(() => {
    if (!isDesktopShell) {
      return;
    }

    const lightTheme = ensureThemeById(preferences.lightThemeId, 'light');
    const darkTheme = ensureThemeById(preferences.darkThemeId, 'dark');
    void (async () => {
      await setDesktopWindowTheme(preferences.themeMode, currentTheme.metadata.variant, {
        bgLight: lightTheme.colors.surface.background,
        fgLight: lightTheme.colors.surface.foreground,
        bgDark: darkTheme.colors.surface.background,
        fgDark: darkTheme.colors.surface.foreground,
      });
    })();
  }, [currentTheme.metadata.variant, ensureThemeById, isDesktopShell, preferences.themeMode, preferences.lightThemeId, preferences.darkThemeId]);

  const applySyncedTheme = useCallback((detail: SettingsSyncedDetail): boolean => {
    if (!detail.adoptTheme) return true;
    const confirmedThemes = availableThemes.filter((theme) => !isUnconfirmedCustomTheme(theme));
    const selectedTheme = confirmedThemes.find((theme) => theme.metadata.id === detail.settings.themeId);
    const followsSystem = detail.settings.useSystemTheme ?? (preferences.themeMode === 'system');
    const variant = followsSystem
      ? getInitialSystemPreference() ? 'dark' : 'light'
      : detail.settings.useSystemTheme === false
        ? selectedTheme?.metadata.variant ?? detail.settings.themeVariant ?? currentTheme.metadata.variant
        : currentTheme.metadata.variant;
    const targetId = (detail.settings.useSystemTheme === false ? detail.settings.themeId : undefined)
      ?? detail.settings[`${variant}ThemeId`];
    if (targetId && !confirmedThemes.some((theme) => theme.metadata.id === targetId)) {
      pendingSettingsThemeRef.current = { runtimeKey: getRuntimeKey(), readRevision: getSettingsReadRevision(), detail };
      return false;
    }
    pendingSettingsThemeRef.current = null;
    if (followsSystem) setSystemPrefersDark(variant === 'dark');
    setPreferences((prev) => resolveThemePreferencesFromSettingsSync(detail, prev, {
      selectedTheme, activeVariant: variant,
    }) ?? prev);
    return true;
  }, [availableThemes, currentTheme.metadata.variant, preferences.themeMode]);

  useEffect(() => {
    const pending = pendingSettingsThemeRef.current;
    if (!pending || pending.runtimeKey !== getRuntimeKey()) return;
    if (pending.readRevision !== getSettingsReadRevision()) {
      pendingSettingsThemeRef.current = null;
      return;
    }
    applySyncedTheme(pending.detail);
  }, [applySyncedTheme]);

  useEffect(() => {
    if (typeof window === 'undefined') {
      return;
    }
    const handleSettingsSynced = (event: Event) => {
      const detail = (event as CustomEvent<SettingsSyncedDetail>).detail?.settings
        ? (event as CustomEvent<SettingsSyncedDetail>).detail
        : null;
      if (!detail) {
        return;
      }

      if (!applySyncedTheme(detail)) {
        console.warn('Settings selected an unavailable theme; retaining the current theme until its file loads.');
        void reloadCustomThemes();
      }
    };

    window.addEventListener('openchamber:settings-synced', handleSettingsSynced);
    return () => window.removeEventListener('openchamber:settings-synced', handleSettingsSynced);
  }, [applySyncedTheme, reloadCustomThemes]);

  const setTheme = useCallback(
    (themeId: string) => {
      const theme = availableThemes.find((candidate) => candidate.metadata.id === themeId);
      if (!theme) {
        return;
      }

      pendingSettingsThemeRef.current = null;
      setPreferences((prev) => {
        if (theme.metadata.variant === 'dark') {
          if (prev.darkThemeId === theme.metadata.id && prev.themeMode === 'dark') {
            return prev;
          }
          themeWriteIntentRef.current = true;
          return {
            ...prev,
            darkThemeId: theme.metadata.id,
            themeMode: 'dark',
          };
        }

        if (prev.lightThemeId === theme.metadata.id && prev.themeMode === 'light') {
          return prev;
        }

        themeWriteIntentRef.current = true;
        return {
          ...prev,
          lightThemeId: theme.metadata.id,
          themeMode: 'light',
        };
      });
    },
    [availableThemes],
  );

  const setThemeModeHandler = useCallback((mode: ThemeMode) => {
    pendingSettingsThemeRef.current = null;
    if (preferences.themeMode === mode) {
      return;
    }

    themeWriteIntentRef.current = true;
    setPreferences((prev) => ({
      ...prev,
      themeMode: mode,
    }));
  }, [preferences.themeMode]);

  const setSystemPreferenceHandler = useCallback(
    (use: boolean) => {
      pendingSettingsThemeRef.current = null;
      if (use) {
        setPreferences((prev) => {
          if (prev.themeMode === 'system') {
            return prev;
          }
          themeWriteIntentRef.current = true;
          return {
            ...prev,
            themeMode: 'system',
          };
        });
        return;
      }

      const fallbackMode: ThemeMode =
        currentTheme.metadata.variant === 'dark' ? 'dark' : 'light';
      setPreferences((prev) => {
        if (prev.themeMode === fallbackMode) {
          return prev;
        }
        themeWriteIntentRef.current = true;
        return {
          ...prev,
          themeMode: fallbackMode,
        };
      });
    },
    [currentTheme.metadata.variant],
  );

  const setLightThemePreference = useCallback(
    (themeId: string) => {
      const theme = availableThemes.find(
        (candidate) =>
          candidate.metadata.id === themeId && candidate.metadata.variant === 'light',
      );
      if (!theme) {
        return;
      }

      pendingSettingsThemeRef.current = null;
      setPreferences((prev) => {
        if (prev.lightThemeId === theme.metadata.id) {
          return prev;
        }
        themeWriteIntentRef.current = true;
        return {
          ...prev,
          lightThemeId: theme.metadata.id,
        };
      });
    },
    [availableThemes],
  );

  const setDarkThemePreference = useCallback(
    (themeId: string) => {
      const theme = availableThemes.find(
        (candidate) =>
          candidate.metadata.id === themeId && candidate.metadata.variant === 'dark',
      );
      if (!theme) {
        return;
      }

      pendingSettingsThemeRef.current = null;
      setPreferences((prev) => {
        if (prev.darkThemeId === theme.metadata.id) {
          return prev;
        }
        themeWriteIntentRef.current = true;
        return {
          ...prev,
          darkThemeId: theme.metadata.id,
        };
      });
    },
    [availableThemes],
  );

  const importTheme = useCallback(async (source: ThemeDefinition | ThemePackageSource, { activate = true }: { activate?: boolean } = {}): Promise<Theme> => {
    if (isVSCode) throw new ThemeImportError('unsupported');
    const runtimeKey = getRuntimeKey();
    const initialPreferences = preferences;
    const runtimeGeneration = themeRuntimeGenerationRef.current;
    const importRequest = ++themeImportRequestRef.current;
    let theme: Theme;
    try {
      const isPackage = isThemePackageSource(source);
      const response = isPackage ? await sendThemePackage(source) : await runtimeFetch('/api/config/themes', {
        method: 'POST',
        credentials: isDesktopLocalOriginActive() ? 'omit' : 'include',
        headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
        body: JSON.stringify({ theme: source }),
      });
      if (!response.ok && isPackage) throw await themePackageError(response);
      if (!response.ok) throw new ThemeImportError(response.status === 409 ? 'conflict' : response.status === 413 ? 'size' : 'save');
      const payload = await response.json();
      theme = themeSchema.parse(payload?.theme);
    } catch (error) {
      if (error instanceof ThemeImportError) throw error;
      throw new ThemeImportError('save');
    }
    if (runtimeKey !== getRuntimeKey() || runtimeGeneration !== themeRuntimeGenerationRef.current) throw new ThemeImportError('connection');
    customThemesRequestRef.current += 1;
    setCustomThemesLoading(false);
    setCustomThemes((current) => [...current.filter((item) => item.metadata.id !== theme.metadata.id), theme]);
    setPreferences((current) => {
      if (!activate || current !== initialPreferences || importRequest !== themeImportRequestRef.current) return current;
      themeWriteIntentRef.current = true;
      pendingSettingsThemeRef.current = null;
      return {
        ...current,
        themeMode: theme.metadata.variant,
        ...(theme.metadata.variant === 'dark' ? { darkThemeId: theme.metadata.id } : { lightThemeId: theme.metadata.id }),
      };
    });
    return theme;
  }, [isVSCode, preferences]);

  const deleteImportedTheme = useCallback(async (themeId: string): Promise<void> => {
    if (isVSCode || !customThemes.some((theme) => theme.metadata.id === themeId)) throw new Error('unsupported');
    const runtimeKey = getRuntimeKey();
    const runtimeGeneration = themeRuntimeGenerationRef.current;
    const response = await runtimeFetch(`/api/config/themes/${encodeURIComponent(themeId)}`, { method: 'DELETE' });
    if (!response.ok) throw new Error('delete');
    z.object({ success: z.literal(true) }).parse(await response.json());
    if (runtimeKey !== getRuntimeKey() || runtimeGeneration !== themeRuntimeGenerationRef.current) throw new ThemeImportError('connection');
    customThemesRequestRef.current += 1;
    setCustomThemesLoading(false);
    forgetCachedCustomTheme(runtimeKey, themeId);
    setCustomThemes((current) => current.filter((theme) => theme.metadata.id !== themeId));
    setPreferences((current) => {
      if (current.lightThemeId !== themeId && current.darkThemeId !== themeId) return current;
      themeWriteIntentRef.current = true;
      pendingSettingsThemeRef.current = null;
      return {
        ...current,
        lightThemeId: current.lightThemeId === themeId ? fallbackThemeForVariant('light').metadata.id : current.lightThemeId,
        darkThemeId: current.darkThemeId === themeId ? fallbackThemeForVariant('dark').metadata.id : current.darkThemeId,
      };
    });
  }, [customThemes, isVSCode]);

  const value: ThemeContextValue = {
    currentTheme,
    availableThemes,
    customThemeIds: customThemes.map((theme) => theme.metadata.id),
    setTheme,
    customThemesConfirmed,
    customThemesLoading,
    reloadCustomThemes,
    importTheme,
    deleteImportedTheme,
    isSystemPreference: preferences.themeMode === 'system',
    setSystemPreference: setSystemPreferenceHandler,
    themeMode: preferences.themeMode,
    setThemeMode: setThemeModeHandler,
    lightThemeId: preferences.lightThemeId,
    darkThemeId: preferences.darkThemeId,
    setLightThemePreference,
    setDarkThemePreference,
  };

  return (
    <ThemeSystemContext.Provider value={value}>
      {children}
    </ThemeSystemContext.Provider>
  );
}
