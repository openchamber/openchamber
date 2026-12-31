import React, { act } from 'react';
import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';

import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import type { ThemeContextValue } from '@/contexts/theme-system-context';
import { useThemeSystem } from '@/contexts/useThemeSystem';
import { getThemePreferencesStorageKey } from '@/contexts/theme-storage';
import { useNativeWindowBackground } from '@/hooks/useNativeWindowBackground';
import { initializeRuntimeEndpoint, MOBILE_DISCONNECTED_RUNTIME_KEY, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { toHexColor } from '@/lib/theme/color';
import { compactTheme } from '@/lib/theme/definition';
import { getDefaultTheme, themes } from '@/lib/theme/themes';
import type { NativeWindowBackground } from './nativeWindowBackground';

const light = toHexColor(getDefaultTheme(false).colors.surface.background) ?? '';
const dark = toHexColor(getDefaultTheme(true).colors.surface.background) ?? '';

const defaultDark = getDefaultTheme(true);
const translucentDark = {
  ...defaultDark,
  metadata: { ...defaultDark.metadata, id: 'translucent-dark' },
  colors: { ...defaultDark.colors, surface: { ...defaultDark.colors.surface, background: '#10141880' } },
};

const customDark = {
  ...defaultDark,
  metadata: { ...defaultDark.metadata, id: 'custom-dark' },
  colors: { ...defaultDark.colors, surface: { ...defaultDark.colors.surface, background: '#203040' } },
};

type Harness = {
  sent: NativeWindowBackground[];
  theme: () => ThemeContextValue;
  setSystemDark: (matches: boolean) => Promise<void>;
};

const withThemedPage = async (systemDark: boolean, run: (harness: Harness) => Promise<void>, prepare?: (page: Window) => void) => {
  const dom = new Window({ url: 'https://localhost/' });
  dom.happyDOM.settings.device.prefersColorScheme = systemDark ? 'dark' : 'light';
  const originals = new Map<string, PropertyDescriptor | undefined>();
  const globals = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    MutationObserver: dom.MutationObserver, Element: dom.Element, HTMLElement: dom.HTMLElement,
    Node: dom.Node, Event: dom.Event, CustomEvent: dom.CustomEvent, IS_REACT_ACT_ENVIRONMENT: true,
    fetch: () => Promise.resolve(Response.json({ themes: [compactTheme(translucentDark)] })),
  };
  for (const [name, value] of Object.entries(globals)) {
    originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  const schemeListeners = new Set<(event: { matches: boolean }) => void>();
  Object.defineProperty(dom, 'matchMedia', {
    configurable: true,
    value: () => ({
      matches: systemDark,
      addEventListener: (_: string, listener: (event: { matches: boolean }) => void) => schemeListeners.add(listener),
      removeEventListener: (_: string, listener: (event: { matches: boolean }) => void) => schemeListeners.delete(listener),
    }),
  });
  const { createRoot } = await import('react-dom/client');
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  const sent: NativeWindowBackground[] = [];
  const setBackground = async (background: NativeWindowBackground) => { sent.push(background); };
  let context: ThemeContextValue | undefined;
  const Page = () => {
    context = useThemeSystem();
    useNativeWindowBackground(setBackground);
    return null;
  };
  try {
    prepare?.(dom);
    await act(async () => root.render(React.createElement(ThemeSystemProvider, null, React.createElement(Page))));
    await run({
      sent,
      theme: () => {
        if (!context) throw new Error('Theme provider has not mounted');
        return context;
      },
      setSystemDark: async (matches) => {
        await act(async () => schemeListeners.forEach((listener) => listener({ matches })));
      },
    });
  } finally {
    await act(async () => root.unmount());
    await dom.happyDOM.abort();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
};

const settle = () => act(async () => { await Promise.resolve(); });

test('system mode sends both backgrounds, and again when the system turns dark, but not for other body styles', async () => {
  await withThemedPage(false, async ({ sent, setSystemDark }) => {
    expect(sent).toEqual([{ mode: 'system', light, dark }]);

    document.body.style.overflow = 'hidden';
    await settle();
    expect(sent).toHaveLength(1);

    await setSystemDark(true);
    expect(sent).toEqual([{ mode: 'system', light, dark }, { mode: 'system', light, dark }]);
  });
});

test('switching from Dark to System sends the new mode though the color on screen stays the same', async () => {
  await withThemedPage(true, async ({ sent, theme }) => {
    await act(async () => theme().setThemeMode('dark'));
    expect(sent.at(-1)).toEqual({ mode: 'dark', light, dark });
    const before = document.body.style.backgroundColor;
    sent.length = 0;

    await act(async () => theme().setThemeMode('system'));
    expect(document.body.style.backgroundColor).toBe(before);
    expect(sent).toEqual([{ mode: 'system', light, dark }]);
  });
});

test('a new background for the theme that is not on screen is sent', async () => {
  const other = themes.find((theme) => theme.metadata.variant === 'dark'
    && toHexColor(theme.colors.surface.background)?.length === 7
    && toHexColor(theme.colors.surface.background) !== dark);
  if (!other) throw new Error('No second dark theme');
  await withThemedPage(false, async ({ sent, theme }) => {
    sent.length = 0;
    await act(async () => theme().setDarkThemePreference(other.metadata.id));
    expect(sent).toEqual([{ mode: 'system', light, dark: toHexColor(other.colors.surface.background) ?? '' }]);
  });
});

test('a transparent body, as the QR scanner leaves it, sends nothing until the color returns', async () => {
  await withThemedPage(true, async ({ sent, theme }) => {
    const color = document.body.style.backgroundColor;
    sent.length = 0;

    document.body.style.setProperty('background-color', 'rgba(0, 0, 0, 0)', 'important');
    await settle();
    await act(async () => theme().setThemeMode('dark'));
    expect(sent).toEqual([]);

    document.body.style.setProperty('background-color', color);
    await settle();
    expect(sent).toEqual([{ mode: 'dark', light, dark }]);
  });
});

test('a translucent theme sends its mode without a color, so the one saved before it is dropped', async () => {
  await withThemedPage(true, async ({ sent, theme }) => {
    await act(async () => theme().setThemeMode('light'));
    expect(sent.at(-1)).toEqual({ mode: 'light', light, dark });

    await act(async () => theme().setTheme(translucentDark.metadata.id));
    expect(sent.at(-1)).toEqual({ mode: 'dark', light, dark: undefined });
    sent.length = 0;

    const color = document.body.style.backgroundColor;
    document.body.style.setProperty('background-color', 'rgba(0, 0, 0, 0)', 'important');
    await settle();
    expect(sent).toEqual([]);

    document.body.style.setProperty('background-color', color);
    await settle();
    expect(sent).toEqual([{ mode: 'dark', light, dark: undefined }]);
  });
});

for (const mode of ['dark', 'light'] as const) {
  test(`before a server connects, the Android app sends the last ${mode} choice and not one stored for its own page`, async () => {
    await withThemedPage(mode === 'light', async ({ sent, theme }) => {
      expect(sent).toEqual([{ mode, light, dark }]);
      expect(theme().currentTheme.metadata.variant).toBe(mode);
      expect(localStorage.getItem('themeMode')).toBe(mode);
    }, (page) => {
      Object.assign(page, { Capacitor: { isNativePlatform: () => true } });
      const ids = { lightThemeId: getDefaultTheme(false).metadata.id, darkThemeId: getDefaultTheme(true).metadata.id };
      localStorage.setItem(getThemePreferencesStorageKey('url:https://localhost'), JSON.stringify({ themeMode: 'system', ...ids }));
      localStorage.setItem('themeMode', mode);
      initializeRuntimeEndpoint();
    });
  });
}

for (const [name, listed] of [['still exists', true], ['is gone', false]] as const) {
  test(`a custom theme chosen on a server sends nothing until that server answers, then its state when it ${name}`, async () => {
    await withThemedPage(true, async ({ sent, theme }) => {
      expect(theme().currentTheme.metadata.id).not.toBe(customDark.metadata.id);
      expect(sent).toEqual([]);

      globalThis.fetch = Object.assign(
        () => Promise.resolve(Response.json({ themes: listed ? [compactTheme(customDark)] : [] })),
        { preconnect: () => undefined },
      );
      await act(async () => switchRuntimeEndpoint({ apiBaseUrl: 'https://server.test', runtimeKey: `server:${name}` }));
      await settle();
      expect(sent.at(-1)).toEqual({ mode: 'dark', light, dark: listed ? '#203040' : dark });
    }, (page) => {
      Object.assign(page, { Capacitor: { isNativePlatform: () => true } });
      globalThis.fetch = Object.assign(() => Promise.reject(new Error('offline')), { preconnect: () => undefined });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: MOBILE_DISCONNECTED_RUNTIME_KEY });
      localStorage.setItem('themeMode', 'dark');
      localStorage.setItem('lightThemeId', getDefaultTheme(false).metadata.id);
      localStorage.setItem('darkThemeId', customDark.metadata.id);
    });
  });
}
