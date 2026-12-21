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

// SAFETY: This render path only reads the optional terminal methods, so no other runtime API can be called.
const runtimeAPIs = { terminal: {} } as RuntimeAPIs;

describe('OpenChamberVisualSettings', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;
  let initialAnimatedActivityIndicators: boolean;
  let initialChatLineHeight: number;
  let globalDescriptors: Map<string, PropertyDescriptor | undefined>;

  const globalNames = ['window', 'document', 'HTMLElement', 'Element', 'Node', 'localStorage', 'sessionStorage', 'IS_REACT_ACT_ENVIRONMENT'];

  beforeEach(() => {
    windowInstance = new Window();
    initialAnimatedActivityIndicators = useSessionDisplayStore.getState().animatedActivityIndicators;
    initialChatLineHeight = useUIStore.getState().chatLineHeight;
    globalDescriptors = new Map(globalNames.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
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
      useUIStore.setState({ chatLineHeight: initialChatLineHeight });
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
});
