import { afterAll, afterEach, beforeAll, describe, expect, spyOn, test } from 'bun:test';
import { act } from 'react';
import { Window } from 'happy-dom';

describe('compaction threshold', () => {
  const browser = new Window({ url: 'http://localhost/' });
  const globals = {
    window: browser, document: browser.document, navigator: browser.navigator, localStorage: browser.localStorage,
    Node: browser.Node, Element: browser.Element, HTMLElement: browser.HTMLElement,
    Event: browser.Event, CustomEvent: browser.CustomEvent, KeyboardEvent: browser.KeyboardEvent,
    MutationObserver: browser.MutationObserver, ResizeObserver: browser.ResizeObserver,
    getComputedStyle: browser.getComputedStyle.bind(browser),
    requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
    cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const originals = Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);

  let buffer: string | number | null = null;
  let saveStatus = 200;
  const puts: unknown[] = [];
  const answer = async (input: string | URL | Request, init?: RequestInit) => {
    const request = new Request(input instanceof Request ? input : new URL(input, 'http://localhost/'), init);
    const path = new URL(request.url).pathname;
    if (path === '/api/config/compaction') {
      puts.push(await request.json());
      return new Response(null, { status: saveStatus });
    }
    if (path === '/api/config') {
      return Response.json([{ type: 'document', path: '/config.json', info: { compaction: { buffer: buffer ?? undefined, keep: { tokens: 12_000 } } } }]);
    }
    if (path === '/api/opencode/compatibility') {
      return Response.json({ state: 'compatible', version: '2.6.4', installation: 'bundled', canInstall: false });
    }
    return Response.json({});
  };

  let fetchSpy: { mockRestore: () => void };
  let mount: () => Promise<void>;
  let unmount: () => Promise<void>;
  let host: HTMLElement;

  beforeAll(async () => {
    Object.assign(globalThis, globals);
    host = document.createElement('div');
    document.body.append(host);
    // happy-dom applies no stylesheet, so it would focus elements a browser keeps out of reach with display: none.
    const focus = browser.HTMLElement.prototype.focus;
    browser.HTMLElement.prototype.focus = function () {
      if (!this.closest('.hidden')) focus.call(this);
    };
    fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(Object.assign(answer, { preconnect: () => {} }));
    const { createRoot } = await import('react-dom/client');
    const { I18nProvider } = await import('@/lib/i18n');
    const { opencodeClient } = await import('@/lib/opencode/client');
    const { CompactionSettings } = await import('./CompactionSettings');
    mount = async () => {
      opencodeClient.clearConfigCache();
      const root = createRoot(host);
      unmount = () => act(async () => root.unmount());
      await act(async () => root.render(<I18nProvider><CompactionSettings /></I18nProvider>));
    };
  });

  afterEach(async () => {
    await unmount();
    puts.length = 0;
    saveStatus = 200;
  });

  afterAll(async () => {
    fetchSpy.mockRestore();
    host.remove();
    await browser.happyDOM.close();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  });

  const render = (initial: string | number | null) => {
    buffer = initial;
    return mount();
  };
  const keepRow = () => host.querySelector<HTMLElement>('[data-settings-item="sessions.compaction-keep"]')!;
  const row = () => host.querySelector<HTMLElement>('[data-settings-item="sessions.compaction-buffer"]')!;
  const trigger = (owner = row()) => owner.querySelector<HTMLButtonElement>('[role="combobox"]')!;
  const field = () => row().querySelector<HTMLInputElement>('input[inputmode="decimal"]');
  const choose = async (label: string, owner = row()) => {
    await act(async () => trigger(owner).click());
    const option = Array.from(document.querySelectorAll<HTMLElement>('[role="option"]')).find((item) => item.textContent === label);
    if (!option) throw new Error(`Missing option ${label}`);
    await act(async () => option.click());
    await act(() => browser.happyDOM.waitUntilComplete());
  };
  const type = (text: string) => act(async () => {
    Object.getOwnPropertyDescriptor(browser.HTMLInputElement.prototype, 'value')?.set?.call(field(), text);
    field()!.dispatchEvent(new Event('input', { bubbles: true }));
  });
  const press = (key: string) => act(async () => {
    field()!.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }));
  });

  test('an own value is saved as the free share and shown in the dropdown', async () => {
    await render(null);
    expect(trigger().textContent).toBe('Default');
    await choose('Other value…');
    expect(document.activeElement === field()).toBe(true);
    await type('18');
    await press('Enter');
    expect(puts).toEqual([{ buffer: '82%' }]);
    expect(trigger().textContent).toBe('18% used');
    await choose('20% used');
    await choose('Default');
    expect(puts.slice(1)).toEqual([{ buffer: '80%' }, { buffer: null }]);
  });

  test('an invalid value stays in the field with an error until fixed or left with Escape', async () => {
    await render('82%');
    await choose('Other value…');
    expect(field()?.value).toBe('18');
    await type('150');
    await act(async () => field()!.blur());
    expect(field()?.value).toBe('150');
    expect(row().querySelector('[role="alert"]')?.textContent).toBe('Enter a number from 1 to 99');
    await type('40');
    await press('Escape');
    expect(field() === null).toBe(true);
    expect(trigger().textContent).toBe('18% used');
    expect(puts).toEqual([]);
  });

  test('opening and leaving the field keeps a precise hand-written reserve', async () => {
    await render('99.94%');
    expect(trigger().textContent).toBe('0.06% used');
    await choose('Other value…');
    await act(async () => field()!.blur());
    expect(field() === null).toBe(true);
    expect(trigger().textContent).toBe('0.06% used');
    expect(puts).toEqual([]);
  });

  test('a failed save restores a hand-written value with no second write', async () => {
    await render('87.5%');
    saveStatus = 500;
    await choose('20% used');
    expect(trigger().textContent).toBe('12.5% used');
    expect(puts).toEqual([{ buffer: '80%' }]);
  });

  test('a token reserve is named as tokens and replaced by one write', async () => {
    await render(64_000);
    expect(trigger().textContent).toBe('64K tokens left');
    await choose('15% used');
    expect(puts).toEqual([{ buffer: '85%' }]);
  });
  test('replacing a hand-written amount of kept context writes once', async () => {
    await render(null);
    await choose('30K tokens', keepRow());
    expect(puts).toEqual([{ keepTokens: 30_000 }]);
  });
});
