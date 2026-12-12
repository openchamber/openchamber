import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';

import type { Session } from '@/lib/opencode/model';
import { I18nProvider } from '@/lib/i18n';
import { useMessageSelectionStore } from '@/stores/useMessageSelectionStore';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';
import { SessionRecapHint, SessionRecapText } from './SessionRecapSpacer';

const LONG_RECAP = 'Reviewed the sample release notes and grouped the changes by area. The example dashboard panel loads. The sample package upgrade finished on both test machines.';
const directory = '/repo';
const sessionId = 'session-1';
const sessionWithRecap = (recap: string): Session => ({
  id: sessionId, projectID: 'project', directory, title: 'test', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 0 },
  metadata: { openchamber: { assist: { recap, suggestion: '', forMessageID: 'message-1', generatedAt: 1 } } },
});

describe('session recap', () => {
  let windowInstance: Window;
  let host: HTMLDivElement;
  let root: Root;
  // Bootstrap stays pending, so each test owns the directory store's contents.
  const sdk = OpenCode.make({ baseUrl: 'http://recap.test', fetch: () => new Promise<Response>(() => undefined) });

  const renderHint = (isMobile: boolean) => act(async () => {
    root.render(
      <SyncProvider sdk={sdk} directory={directory}>
        <I18nProvider><SessionRecapHint sessionId={sessionId} directory={directory} isMobile={isMobile} /></I18nProvider>
      </SyncProvider>,
    );
  });
  const stageRecap = (recap: string) => act(async () => {
    const store = getSyncChildStores().getChild(directory);
    if (!store) throw new Error('Expected mounted directory store');
    store.setState({ session: [sessionWithRecap(recap)] });
  });
  const toggle = () => {
    const button = host.querySelector('button');
    if (!button) throw new Error('no recap button');
    return button;
  };
  const click = () => act(async () => { toggle().click(); });

  beforeEach(() => {
    windowInstance = new Window({ url: 'http://localhost' });
    Object.assign(globalThis, {
      window: windowInstance,
      document: windowInstance.document,
      localStorage: windowInstance.localStorage,
      HTMLElement: windowInstance.HTMLElement,
      Element: windowInstance.Element,
      Node: windowInstance.Node,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    useMessageSelectionStore.getState().end();
    host = document.createElement('div');
    document.body.appendChild(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => { root.unmount(); });
    useMessageSelectionStore.getState().end();
    await windowInstance.happyDOM.close();
  });

  test('a tap on the recap in its hint wrapper opens it in full and a second tap clamps it again', async () => {
    await renderHint(true);
    await stageRecap(LONG_RECAP);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().className).toContain('line-clamp-3');

    await click();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');
    expect(toggle().className).not.toContain('line-clamp');
    expect(toggle().className).toContain('[overflow-wrap:anywhere]');
    expect(toggle().textContent).toContain('The sample package upgrade finished on both test machines.');

    await click();
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
    expect(toggle().className).toContain('line-clamp-3');
  });

  test('nothing between the recap and the page swallows a tap, and the wrapper carries the class the hide rules key on', async () => {
    await renderHint(false);
    await stageRecap(LONG_RECAP);

    expect(toggle().closest('.oc-recap-hint')).not.toBeNull();
    for (let node: Element | null = toggle(); node && node !== host; node = node.parentElement) {
      expect(node.className).not.toContain('pointer-events-none');
    }
  });

  test('a new recap opens clamped', async () => {
    await renderHint(false);
    await stageRecap(LONG_RECAP);
    await click();
    expect(toggle().getAttribute('aria-expanded')).toBe('true');

    await stageRecap(`${LONG_RECAP} One more line.`);
    expect(toggle().getAttribute('aria-expanded')).toBe('false');
  });

  test('desktop clamps to two lines', async () => {
    await act(async () => {
      root.render(<I18nProvider><SessionRecapText recap={LONG_RECAP} isMobile={false} /></I18nProvider>);
    });
    expect(toggle().className).toContain('line-clamp-2');
  });

  test('an open recap is capped to the room above it in the chat scroller and scrolls inside', async () => {
    host.className = 'chat-scroll';
    host.getBoundingClientRect = () => new windowInstance.DOMRect(0, 56, 400, 304);
    await renderHint(true);
    await stageRecap(LONG_RECAP);
    toggle().getBoundingClientRect = () => new windowInstance.DOMRect(12, 131, 376, 69);

    await click();
    expect(toggle().style.maxHeight).toBe('96px');
    expect(toggle().className).toContain('overflow-y-auto');

    await click();
    expect(toggle().style.maxHeight).toBe('');
  });

  describe('the chat scroller height watch', () => {
    // Each instance records what it observes and whether it was disconnected, so a test sees live observations.
    type Watch = { callback: () => void; target: Element | null; disconnected: boolean };
    let watches: Watch[];
    let height: number;
    const active = () => watches.filter((watch) => watch.target !== null && !watch.disconnected);
    // Names, not elements: a failing toEqual on happy-dom elements tries to print the whole DOM and hangs.
    const activeTargets = () => active().map((watch) => (watch.target === host ? 'chat-scroll' : 'other element'));
    // Fires only the callbacks of instances that still observe the chat scroller, as a real observer would.
    const resizeScroller = () => act(async () => {
      active().filter((watch) => watch.target === host).forEach((watch) => watch.callback());
    });

    beforeEach(() => {
      watches = [];
      height = 304;
      class FakeResizeObserver {
        private readonly watch: Watch;
        constructor(callback: () => void) {
          this.watch = { callback, target: null, disconnected: false };
          watches.push(this.watch);
        }
        observe(target: Element) { this.watch.target = target; }
        disconnect() { this.watch.disconnected = true; }
      }
      Object.assign(globalThis, { ResizeObserver: FakeResizeObserver });
      host.className = 'chat-scroll';
      Object.defineProperty(host, 'clientHeight', { configurable: true, get: () => height });
    });

    afterEach(() => {
      Reflect.deleteProperty(globalThis, 'ResizeObserver');
    });

    const openRecap = async () => {
      await renderHint(true);
      await stageRecap(LONG_RECAP);
      expect(activeTargets()).toEqual([]);
      await click();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
    };

    test('an open recap folds when the chat scroller changes height, and not when it keeps its height', async () => {
      await openRecap();
      expect(activeTargets()).toEqual(['chat-scroll']);

      await resizeScroller();
      expect(toggle().getAttribute('aria-expanded')).toBe('true');
      expect(activeTargets()).toEqual(['chat-scroll']);

      height = 120;
      await resizeScroller();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(activeTargets()).toEqual([]);
    });

    test('folding the recap by a tap stops watching the chat scroller', async () => {
      await openRecap();
      expect(activeTargets()).toEqual(['chat-scroll']);

      await click();
      expect(toggle().getAttribute('aria-expanded')).toBe('false');
      expect(activeTargets()).toEqual([]);
    });

    test('unmounting an open recap stops watching the chat scroller', async () => {
      await openRecap();
      expect(activeTargets()).toEqual(['chat-scroll']);

      await act(async () => { root.unmount(); });
      expect(activeTargets()).toEqual([]);
    });
  });

  test('an open recap does not trap scrolling', async () => {
    await renderHint(false);
    await stageRecap(LONG_RECAP);
    await click();
    expect(toggle().className).not.toContain('overscroll');
  });

  test('selecting messages makes the hint inert, and ending the selection restores it', async () => {
    await renderHint(false);
    await stageRecap(LONG_RECAP);
    const wrapper = () => host.querySelector('.oc-recap-hint');
    expect(wrapper()?.hasAttribute('inert')).toBe(false);

    await act(async () => { useMessageSelectionStore.getState().begin(sessionId, 'user:turn-1'); });
    expect(wrapper()?.hasAttribute('inert')).toBe(true);

    await act(async () => { useMessageSelectionStore.getState().end(sessionId); });
    expect(wrapper()?.hasAttribute('inert')).toBe(false);
  });
});

describe('states that hide the recap hint', () => {
  const sheets = ['design-system.css', 'mobile.css'].map((name) => readFileSync(new URL(`../../styles/${name}`, import.meta.url), 'utf8'));
  const hideRules = sheets.flatMap((css) => [...css.matchAll(/[^{}]*\.oc-recap-hint\s*\{([^}]*)\}/g)])
    .map((match) => match[1] ?? '')
    .filter((body) => /opacity:\s*0\s*;/.test(body));

  test('each takes the recap out of the tab order and the accessibility tree and off the pointer', () => {
    expect(hideRules.length).toBe(3);
    for (const body of hideRules) {
      expect(/visibility:\s*hidden/.test(body)).toBe(true);
      expect(/pointer-events:\s*none/.test(body)).toBe(true);
    }
  });
});
