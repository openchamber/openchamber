import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';

import { ThemeSystemProvider } from '@/contexts/ThemeSystemContext';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { RuntimeAPIs } from '@/lib/api/types';
import { I18nProvider } from '@/lib/i18n';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useUIStore } from '@/stores/useUIStore';

import { OpenChamberVisualSettings } from './OpenChamberVisualSettings';

// React decides how it hears typing when it loads, so it needs a document by then.
const loadReactDom = async () => {
  const browser = new Window();
  const descriptors = new Map(['window', 'document'].map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, { window: browser, document: browser.document });
  try {
    return await import('react-dom/client');
  } finally {
    for (const [name, descriptor] of descriptors) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    browser.close();
  }
};
const { createRoot } = await loadReactDom();

const deferred = <Value,>() => {
  let resolve!: (value: Value) => void;
  const promise = new Promise<Value>((done) => { resolve = done; });
  return { promise, resolve };
};

// SAFETY: This render path only reads the optional terminal methods, so no other runtime API can be called.
const runtimeAPIs = { terminal: {} } as RuntimeAPIs;

describe('OpenChamberVisualSettings', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;
  let initialAnimatedActivityIndicators: boolean;
  let initialChatLineHeight: number;
  let initialUiFont: ReturnType<typeof useUIStore.getState>['uiFont'];
  let initialMonoFont: ReturnType<typeof useUIStore.getState>['monoFont'];
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;

  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'File', 'localStorage', 'sessionStorage', 'IS_REACT_ACT_ENVIRONMENT'];

  beforeEach(() => {
    windowInstance = new Window();
    initialAnimatedActivityIndicators = useSessionDisplayStore.getState().animatedActivityIndicators;
    initialChatLineHeight = useUIStore.getState().chatLineHeight;
    initialUiFont = useUIStore.getState().uiFont;
    initialMonoFont = useUIStore.getState().monoFont;
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      File: windowInstance.File,
      localStorage: windowInstance.localStorage,
      sessionStorage: windowInstance.sessionStorage,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    try {
      await act(async () => root.unmount());
    } finally {
      useSessionDisplayStore.setState({ animatedActivityIndicators: initialAnimatedActivityIndicators });
      useUIStore.setState({ chatLineHeight: initialChatLineHeight, uiFont: initialUiFont, monoFont: initialMonoFont });
      windowInstance.close();
      for (const [name, descriptor] of globalDescriptors) {
        if (descriptor) Object.defineProperty(globalThis, name, descriptor);
        else Reflect.deleteProperty(globalThis, name);
      }
    }
  });

  test('renders session activity when it is the only visible setting', async () => {
    await act(async () => root.render(
      <RuntimeAPIContext.Provider value={runtimeAPIs}>
        <ThemeSystemProvider>
          <I18nProvider>
            <OpenChamberVisualSettings visibleSettings={['animatedActivityIndicators']} />
          </I18nProvider>
        </ThemeSystemProvider>
      </RuntimeAPIContext.Provider>,
    ));

    expect(host.querySelector('[data-settings-item="appearance.session-activity"]')).not.toBeNull();
  });

  const renderSpacing = () => act(async () => root.render(
    <RuntimeAPIContext.Provider value={runtimeAPIs}>
      <ThemeSystemProvider>
        <I18nProvider>
          <OpenChamberVisualSettings visibleSettings={['spacing']} />
        </I18nProvider>
      </ThemeSystemProvider>
    </RuntimeAPIContext.Provider>,
  ));

  const field = (id: string) => {
    const element = host.querySelector<HTMLElement>(`[data-settings-item="${id}"]`);
    if (!element) throw new Error(`Missing setting: ${id}`);
    return element;
  };

  const renderFonts = (apis: RuntimeAPIs) => act(async () => root.render(
    <RuntimeAPIContext.Provider value={apis}>
      <ThemeSystemProvider>
        <I18nProvider>
          <OpenChamberVisualSettings visibleSettings={['fontSize', 'terminalFontSize']} />
        </I18nProvider>
      </ThemeSystemProvider>
    </RuntimeAPIContext.Provider>,
  ));

  for (const commit of ['Enter', 'blur'] as const) {
    test(`typing a chat line height digit by digit saves only the finished number on ${commit}`, async () => {
      useUIStore.setState({ chatLineHeight: 100 });
      await renderSpacing();
      const input = field('appearance.chat-line-height').querySelector('input');
      const setValue = Object.getOwnPropertyDescriptor(windowInstance.HTMLInputElement.prototype, 'value')?.set;
      if (!input || !setValue) throw new Error('Missing line height input');
      const saved: number[] = [];
      const unsubscribe = useUIStore.subscribe((state, previous) => {
        if (state.chatLineHeight !== previous.chatLineHeight) saved.push(state.chatLineHeight);
      });

      try {
        await act(async () => input.focus());
        for (const draft of ['1', '13', '130']) {
          await act(async () => {
            setValue.call(input, draft);
            input.dispatchEvent(new window.Event('input', { bubbles: true }));
          });
          expect(input.value).toBe(draft);
        }
        expect(saved).toEqual([]);

        await act(async () => {
          if (commit === 'blur') input.blur();
          else input.dispatchEvent(new window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }));
        });
        expect(saved).toEqual([130]);
        expect(input.value).toBe('130');
      } finally {
        unsubscribe();
      }
    });
  }

  test('on a phone the line height buttons are named apart from the spacing ones', async () => {
    window.__OPENCHAMBER_SURFACE__ = 'mobile';
    await renderSpacing();

    const buttonNames = (id: string) => [...field(id).querySelectorAll('button[aria-labelledby]')].map((button) => (
      (button.getAttribute('aria-labelledby') ?? '').split(' ')
        .map((part) => document.getElementById(part)?.getAttribute('aria-label')).join(' ')
    ));
    expect(buttonNames('appearance.chat-line-height')).toEqual([
      'Decrease value Chat line height percentage',
      'Increase value Chat line height percentage',
    ]);
    expect(buttonNames('appearance.spacing-density')).toEqual([
      'Decrease value Spacing density',
      'Increase value Spacing density',
    ]);
  });

  test('uploads, offers and deletes a server font, falling back when it was selected', async () => {
    const font = {
      id: '1234567890abcdef1234567890abcdef',
      name: 'Demo Mono.woff2',
      family: 'Demo Mono',
      format: 'woff2' as const,
      size: 2048,
      uploadedAt: 1234,
    };
    let uploadedName = '';
    let removed = '';
    const apis: RuntimeAPIs = {
      ...runtimeAPIs,
      hostedFonts: {
        list: async () => ({ status: 'available' as const, fonts: [] }),
        upload: async (file: File) => { uploadedName = file.name; return font; },
        read: async () => ({ status: 'not-found' as const }),
        remove: async (id: string) => { removed = id; return { removed: true }; },
      },
    };
    await renderFonts(apis);
    await act(async () => {});
    expect(field('appearance.hosted-fonts').textContent).toContain('No server fonts uploaded');

    const input = field('appearance.hosted-fonts').querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('Missing hosted font input');
    const file = new File([new Uint8Array([0x77, 0x4f, 0x46, 0x32])], font.name, { type: 'font/woff2' });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
    expect(uploadedName).toBe(font.name);
    expect(field('appearance.hosted-fonts').textContent).toContain('Demo Mono');
    expect(field('appearance.hosted-fonts').textContent).toContain('WOFF2 · 2.0 KB');

    const option = `hosted:${font.id}` as const;
    await act(async () => useUIStore.setState({ uiFont: option, monoFont: option }));
    expect(host.textContent).toContain('Demo Mono');

    const deleteButton = [...field('appearance.hosted-fonts').querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Delete'));
    if (!deleteButton) throw new Error('Missing hosted font delete button');
    await act(async () => deleteButton.click());
    expect(removed).toBe(font.id);
    expect(useUIStore.getState().uiFont).toBe('system');
    expect(useUIStore.getState().monoFont).toBe('system-mono');
    expect(field('appearance.hosted-fonts').textContent).toContain('No server fonts uploaded');
  });

  const renderHostedFonts = async () => {
    const apis: RuntimeAPIs = {
      ...runtimeAPIs,
      hostedFonts: {
        list: async () => ({ status: 'available' as const, fonts: [] }),
        upload: async () => { throw new Error('not used'); },
        read: async () => ({ status: 'not-found' as const }),
        remove: async () => ({ removed: false }),
      },
    };
    await renderFonts(apis);
    await act(async () => {});
    const input = field('appearance.hosted-fonts').querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('Missing hosted font input');
    return input;
  };

  const withNavigator = async (
    navigatorProps: { userAgent: string; platform: string; maxTouchPoints: number },
    run: () => Promise<void>,
  ): Promise<void> => {
    const originalNavigator = Object.getOwnPropertyDescriptor(globalThis, 'navigator');
    Object.defineProperty(globalThis, 'navigator', { configurable: true, value: navigatorProps });
    try {
      await run();
    } finally {
      if (originalNavigator) Object.defineProperty(globalThis, 'navigator', originalNavigator);
      else Reflect.deleteProperty(globalThis, 'navigator');
    }
  };

  test('keeps the font file filter on desktop browsers', async () => {
    await withNavigator(
      { userAgent: 'Mozilla/5.0 (X11; Linux x86_64) AppleWebKit/537.36', platform: 'Linux x86_64', maxTouchPoints: 0 },
      async () => {
        const input = await renderHostedFonts();
        expect(input.getAttribute('accept')).toBe('.woff2,.woff,.ttf,.otf,font/woff2,font/woff,font/ttf,font/otf');
      },
    );
  });

  for (const [device, navigatorProps, capacitorPlatform] of [
    ['an iPhone', { userAgent: 'Mozilla/5.0 (iPhone; CPU iPhone OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', platform: 'iPhone', maxTouchPoints: 5 }],
    ['an iPad', { userAgent: 'Mozilla/5.0 (iPad; CPU OS 18_7 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', platform: 'iPad', maxTouchPoints: 5 }],
    ['an iPad in desktop mode', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko)', platform: 'MacIntel', maxTouchPoints: 5 }],
    ['an iPod touch', { userAgent: 'Mozilla/5.0 (iPod touch; CPU iPhone OS 15_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Mobile/15E148', platform: 'iPod', maxTouchPoints: 5 }],
    ['the Capacitor iOS app', { userAgent: 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15', platform: 'MacIntel', maxTouchPoints: 0 }, 'ios'],
  ] as const) {
    test(`omits the font file filter on ${device} so woff2 files stay selectable`, async () => {
      if (capacitorPlatform) {
        Object.defineProperty(windowInstance, 'Capacitor', {
          configurable: true,
          value: { getPlatform: () => capacitorPlatform },
        });
      }
      await withNavigator(navigatorProps, async () => {
        const input = await renderHostedFonts();
        expect(input.hasAttribute('accept')).toBe(false);
      });
    });
  }

  test('shows a list failure without presenting it as an empty server', async () => {
    const apis: RuntimeAPIs = {
      ...runtimeAPIs,
      hostedFonts: {
        list: async () => { throw new Error('offline'); },
        upload: async () => { throw new Error('not used'); },
        read: async () => ({ status: 'not-found' }),
        remove: async () => ({ removed: false }),
      },
    };
    await renderFonts(apis);
    await act(async () => {});
    const text = field('appearance.hosted-fonts').textContent ?? '';
    expect(text).toContain("Couldn't load server fonts.");
    expect(text).not.toContain('No server fonts uploaded.');
  });

  test('does not enforce a client-side font size limit', async () => {
    let uploads = 0;
    const apis: RuntimeAPIs = {
      ...runtimeAPIs,
      hostedFonts: {
        list: async () => ({ status: 'available', fonts: [] }),
        upload: async (file) => {
          uploads += 1;
          return { id: 'eeeeeeeeeeeeeeeeeeeeeeeeeeeeeeee', name: file.name, family: 'Large', format: 'woff2', size: file.size, uploadedAt: 1 };
        },
        read: async () => ({ status: 'not-found' }),
        remove: async () => ({ removed: false }),
      },
    };
    await renderFonts(apis);
    await act(async () => {});
    const input = field('appearance.hosted-fonts').querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('Missing hosted font input');
    const file = new File([new Uint8Array([1])], 'Large.woff2', { type: 'font/woff2' });
    Object.defineProperty(file, 'size', { configurable: true, value: 25 * 1024 * 1024 + 1 });
    Object.defineProperty(input, 'files', { configurable: true, value: [file] });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
    expect(uploads).toBe(1);
    expect(field('appearance.hosted-fonts').textContent).toContain('Large');
    expect(field('appearance.hosted-fonts').textContent).not.toContain('Up to');
  });

  test('shows the structured server reason when an upload fails', async () => {
    const apis: RuntimeAPIs = {
      ...runtimeAPIs,
      hostedFonts: {
        list: async () => ({ status: 'available', fonts: [] }),
        upload: async () => { throw new Error('Font storage is unavailable'); },
        read: async () => ({ status: 'not-found' }),
        remove: async () => ({ removed: false }),
      },
    };
    await renderFonts(apis);
    await act(async () => {});
    const input = field('appearance.hosted-fonts').querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('Missing hosted font input');
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array([1])], 'Rejected.woff2')] });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
    expect(field('appearance.hosted-fonts').textContent).toContain('Font storage is unavailable');
    expect(field('appearance.hosted-fonts').textContent).not.toContain('No server fonts uploaded.');
  });

  test('clears the old host immediately and ignores stale upload and delete completions', async () => {
    const fontA = { id: 'aaaaaaaaaaaaaaaaaaaaaaaaaaaaaaaa', name: 'Host A.woff2', family: 'Host A', format: 'woff2' as const, size: 100, uploadedAt: 1 };
    const fontB = { id: 'bbbbbbbbbbbbbbbbbbbbbbbbbbbbbbbb', name: 'Host B.woff2', family: 'Host B', format: 'woff2' as const, size: 100, uploadedAt: 2 };
    const fontC = { id: 'cccccccccccccccccccccccccccccccc', name: 'Host C.woff2', family: 'Host C', format: 'woff2' as const, size: 100, uploadedAt: 3 };
    const staleUpload = { id: 'dddddddddddddddddddddddddddddddd', name: 'Old Upload.woff2', family: 'Old Upload', format: 'woff2' as const, size: 100, uploadedAt: 4 };
    const secondList = deferred<{ status: 'available'; fonts: (typeof fontB)[] }>();
    const thirdList = deferred<{ status: 'available'; fonts: (typeof fontC)[] }>();
    const uploadDone = deferred<typeof staleUpload>();
    const removeDone = deferred<{ removed: boolean }>();
    let lists = 0;
    const apis: RuntimeAPIs = {
      ...runtimeAPIs,
      hostedFonts: {
        list: async () => {
          lists += 1;
          if (lists === 1) return { status: 'available', fonts: [fontA] };
          return lists === 2 ? secondList.promise : thirdList.promise;
        },
        upload: async () => uploadDone.promise,
        read: async () => ({ status: 'not-found' }),
        remove: async () => removeDone.promise,
      },
    };
    await renderFonts(apis);
    await act(async () => {});
    expect(field('appearance.hosted-fonts').textContent).toContain('Host A');

    const input = field('appearance.hosted-fonts').querySelector<HTMLInputElement>('input[type="file"]');
    if (!input) throw new Error('Missing hosted font input');
    Object.defineProperty(input, 'files', { configurable: true, value: [new File([new Uint8Array([1])], 'Pending.woff2')] });
    await act(async () => input.dispatchEvent(new window.Event('change', { bubbles: true })));
    await act(async () => window.dispatchEvent(new window.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} })));
    const text = field('appearance.hosted-fonts').textContent ?? '';
    expect(text).not.toContain('Host A');
    expect(text).toContain('Loading server fonts');
    expect(text).not.toContain('No server fonts uploaded');

    await act(async () => uploadDone.resolve(staleUpload));
    expect(field('appearance.hosted-fonts').textContent).not.toContain('Old Upload');
    await act(async () => secondList.resolve({ status: 'available', fonts: [fontB] }));
    expect(field('appearance.hosted-fonts').textContent).toContain('Host B');

    const optionB = `hosted:${fontB.id}` as const;
    await act(async () => useUIStore.setState({ uiFont: optionB, monoFont: optionB }));
    const deleteButton = [...field('appearance.hosted-fonts').querySelectorAll('button')]
      .find((button) => button.textContent?.includes('Delete'));
    if (!deleteButton) throw new Error('Missing hosted font delete button');
    await act(async () => deleteButton.click());
    await act(async () => window.dispatchEvent(new window.CustomEvent('openchamber:runtime-endpoint-changed', { detail: {} })));
    const optionC = `hosted:${fontC.id}` as const;
    await act(async () => useUIStore.setState({ uiFont: optionC, monoFont: optionC }));
    await act(async () => removeDone.resolve({ removed: true }));
    expect(useUIStore.getState().uiFont).toBe(optionC);
    expect(useUIStore.getState().monoFont).toBe(optionC);
    await act(async () => thirdList.resolve({ status: 'available', fonts: [fontC] }));
    expect(field('appearance.hosted-fonts').textContent).toContain('Host C');
  });
});
