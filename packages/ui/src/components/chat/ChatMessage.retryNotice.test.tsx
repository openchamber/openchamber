import React, { act } from 'react';
import { afterAll, afterEach, describe, expect, test } from 'bun:test';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { ThemeSystemContext, type ThemeContextValue } from '@/contexts/theme-system-context';
import { getDefaultTheme } from '@/lib/theme/themes';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import type { UserMessage } from '@/lib/opencode/model';
import { SyncProvider } from '@/sync/sync-context';
import { applyRetryOverlay } from './lib/turns/applyRetryOverlay';
import { loadMarkdownRendererModule } from './markdownRendererLoader';

const browser = new Window({ url: 'http://localhost/' });
const globals = {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  sessionStorage: browser.sessionStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  SVGElement: browser.SVGElement,
  Text: browser.Text,
  CustomEvent: browser.CustomEvent,
  DOMRect: browser.DOMRect,
  MutationObserver: browser.MutationObserver,
  Event: browser.Event,
  MouseEvent: browser.MouseEvent,
  customElements: browser.customElements,
  ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
};
const previousGlobals = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
for (const [name, value] of Object.entries(globals)) Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });

const { default: ChatMessage } = await import('./ChatMessage');

const sdk = OpenCode.make({ baseUrl: 'http://localhost', fetch: async () => Response.json([]) });
const unavailable = (): never => { throw new Error('Message rendering must not call runtime APIs'); };
const runtimeApis: RuntimeAPIs = {
  runtime: { platform: 'web', isDesktop: false, isVSCode: false },
  get terminal() { return unavailable(); }, get git() { return unavailable(); },
  get files() { return unavailable(); }, get settings() { return unavailable(); },
  get permissions() { return unavailable(); }, get notifications() { return unavailable(); },
  get sourceControl() { return unavailable(); },
};
const theme = getDefaultTheme(true);
const themeContext: ThemeContextValue = {
  currentTheme: theme, availableThemes: [theme], customThemeIds: [], customThemesLoading: false,
  setTheme: unavailable, reloadCustomThemes: unavailable, importTheme: unavailable,
  deleteImportedTheme: unavailable, isSystemPreference: false, setSystemPreference: unavailable,
  themeMode: 'dark', setThemeMode: unavailable, lightThemeId: getDefaultTheme(false).metadata.id,
  darkThemeId: theme.metadata.id, setLightThemePreference: unavailable, setDarkThemePreference: unavailable,
};
const SESSION_ID = 'ses_retry';
const RETRY_MESSAGE = 'Retrying in 2s (attempt 2)';
let root: Root | undefined;
let container: HTMLDivElement | undefined;

afterEach(async () => {
  await act(async () => { root?.unmount(); });
  container?.remove();
  root = undefined;
});

afterAll(() => {
  browser.close();
  for (const [name, descriptor] of previousGlobals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
});

describe('retry notice rendering', () => {
  test('renders a retry notice that arrives before an assistant message', async () => {
    const [, notice] = applyRetryOverlay(
      [{ info: { id: 'msg_user', sessionID: SESSION_ID, role: 'user', time: { created: 1 } } satisfies UserMessage, parts: [] }],
      { sessionId: SESSION_ID, lastIdleAt: 1, notice: { message: RETRY_MESSAGE, fallbackTimestamp: 2 } },
    );
    expect(notice?.info.role).toBe('assistant');
    await loadMarkdownRendererModule();

    container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);
    await act(async () => {
      root?.render(
        <RuntimeAPIContext.Provider value={runtimeApis}>
          <ThemeSystemContext.Provider value={themeContext}>
            <SyncProvider sdk={sdk} directory="">
              <I18nProvider>
                <ChatMessage message={{ info: notice!.info, parts: [] }} />
              </I18nProvider>
            </SyncProvider>
          </ThemeSystemContext.Provider>
        </RuntimeAPIContext.Provider>,
      );
    });
    expect(container.textContent).toContain(RETRY_MESSAGE);
  });
});
