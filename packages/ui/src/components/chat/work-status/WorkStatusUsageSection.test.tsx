import { expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { createJSONStorage } from 'zustand/middleware';
import { I18nProvider } from '@/lib/i18n';
import { getBackgroundNetworkState, runBackgroundNetworkTask } from '@/lib/background-network';
import { useConfigStore } from '@/stores/useConfigStore';
import { useQuotaStore } from '@/stores/useQuotaStore';
import { useUIStore } from '@/stores/useUIStore';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { ProviderResult } from '@/types';

// Base UI reads the DOM environment when its module loads, so the section is
// imported after a test installs its DOM, never at file load.
const loadUsageSection = async () => (await import('./WorkStatusUsageSection')).WorkStatusUsageSection;

const mountUsage = () => {
  const dom = new Window({ url: 'http://usage.test' });
  const originals = new Map<string, PropertyDescriptor | undefined>();
  for (const [key, value] of Object.entries({
    window: dom,
    document: dom.document,
    navigator: dom.navigator,
    Node: dom.Node,
    Element: dom.Element,
    getComputedStyle: dom.getComputedStyle.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
    cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    ResizeObserver: dom.ResizeObserver,
    HTMLIFrameElement: dom.HTMLIFrameElement,
    localStorage: dom.localStorage,
    HTMLElement: dom.HTMLElement,
    Event: dom.Event,
    IS_REACT_ACT_ENVIRONMENT: true,
  })) {
    originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
    Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
  }
  const container = document.createElement('div');
  document.body.append(container);
  const root = createRoot(container);
  return {
    dom, container, root,
    close: async () => {
      await act(async () => root.unmount());
      await dom.happyDOM.close();
      for (const [key, descriptor] of originals) {
        if (descriptor) Object.defineProperty(globalThis, key, descriptor);
        else Reflect.deleteProperty(globalThis, key);
      }
    },
  };
};

test('the collapsed headline shows the compacted count the row shows', async () => {
  const { root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const previousQuota = useQuotaStore.getState();
  const previousProvider = useConfigStore.getState().currentProviderId;
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  try {
    useConfigStore.setState({ currentProviderId: 'github-copilot' });
    useQuotaStore.setState({
      dropdownProviderIds: ['github-copilot'],
      results: [{
        providerId: 'github-copilot',
        providerName: 'GitHub Copilot',
        ok: true,
        configured: true,
        fetchedAt: 0,
        usage: { windows: { premium_interactions: {
          usedPercent: 19.8,
          remainingPercent: 80.2,
          windowSeconds: null,
          resetAfterSeconds: null,
          resetAt: null,
          resetAtFormatted: null,
          resetAfterFormatted: null,
          valueLabel: '4,074.9 / 20,000 used',
          credits: { used: 4074.9, limit: 20000 },
        } } },
      }],
    });
    await act(async () => root.render(<I18nProvider><WorkStatusUsageSection /></I18nProvider>));
    const heading = container.querySelector('[data-work-status-heading]')?.textContent ?? '';
    expect(heading).toContain('AI Credits4.1K / 20K');
    expect(heading).not.toContain('used');
  } finally {
    await close();
    load.mockRestore();
    useQuotaStore.setState({ dropdownProviderIds: previousQuota.dropdownProviderIds, results: previousQuota.results });
    useConfigStore.setState({ currentProviderId: previousProvider });
  }
});

test('provider folds are independent, remembered, and leave the active headline and refresh available', async () => {
  const { dom, root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const previousUI = useUIStore.getState();
  const previousQuota = useQuotaStore.getState();
  const previousProvider = useConfigStore.getState().currentProviderId;
  const { name, storage } = useUIStore.persist.getOptions();
  if (!name) throw new Error('UI store persistence is unavailable');
  useUIStore.persist.setOptions({ storage: createJSONStorage(() => dom.localStorage) });

  const result = (providerId: ProviderResult['providerId'], providerName: string, usedPercent: number | null): ProviderResult => ({
    providerId, providerName, configured: true, ok: true, fetchedAt: 123,
    usage: usedPercent === null ? null : { windows: { '5h': {
      usedPercent, remainingPercent: 100 - usedPercent, windowSeconds: 18000,
      resetAfterSeconds: null, resetAt: null, resetAtFormatted: null, resetAfterFormatted: null,
    } } },
  });
  const codex = { ...result('codex', 'Codex', 42), accountLabel: 'Demo account' };
  const results = [result('claude', 'Claude', 27), codex, result('openrouter', 'OpenRouter', null)];
  const dropdownProviderIds = results.map(({ providerId }) => providerId);
  const requests: string[] = [];
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : input.toString(), dom.location.href).pathname;
    requests.push(path);
    if (path === '/api/quota/providers') return Response.json({ providers: dropdownProviderIds });
    const answer = results.find(({ providerId }) => path === `/api/quota/${providerId}`);
    if (answer) return Response.json(answer);
    throw new Error(`Unexpected request: ${path}`);
  });
  const button = (selector: string) => {
    const found = container.querySelector<HTMLButtonElement>(selector);
    if (!found) throw new Error(`Missing button: ${selector}`);
    return found;
  };
  const labelFor = (target: HTMLButtonElement) => document.getElementById(target.getAttribute('aria-labelledby') ?? '');
  const findProviderButton = (label: string) => Array.from(container.querySelectorAll<HTMLButtonElement>('button')).find((candidate) => (
    candidate.getAttribute('aria-label') ?? labelFor(candidate)?.textContent ?? candidate.textContent
  )?.startsWith(label));
  const provider = (label: string) => {
    const found = findProviderButton(label);
    if (!found) throw new Error(`Missing provider button: ${label}`);
    return found;
  };
  const usage = () => button('[data-work-status-heading] button[aria-expanded]');
  const click = async (target: HTMLButtonElement) => act(async () => target.click());
  const headline = () => document.getElementById(usage().getAttribute('aria-describedby') ?? '')?.textContent;
  const bodyFor = (target: HTMLButtonElement) => {
    const body = document.getElementById(target.getAttribute('aria-controls') ?? '');
    if (!body) throw new Error('Provider button has no linked body');
    return body;
  };

  try {
    useUIStore.setState({ workStatusExpandedSections: {} });
    useConfigStore.setState({ currentProviderId: 'openai' });
    useQuotaStore.setState({ dropdownProviderIds, results, displayMode: 'usage' });
    await act(async () => root.render(<I18nProvider><WorkStatusUsageSection visible={false} /></I18nProvider>));
    await click(usage());

    const codexButton = provider('Codex');
    expect(codexButton.hasAttribute('aria-label')).toBe(false);
    expect(/Codex\s*Demo account/.test(labelFor(codexButton)?.textContent ?? '')).toBe(true);
    const codexBody = bodyFor(codexButton);
    const claudeBody = bodyFor(provider('Claude'));
    expect(codexBody).not.toBe(claudeBody);
    expect(codexBody.hidden).toBe(false);
    expect(claudeBody.hidden).toBe(false);
    expect(container.textContent).toContain('OpenRouterNo rate limits reported.');
    expect(findProviderButton('OpenRouter')).toBeUndefined();

    // The label sits under the overlay button, so the row's tooltip carries the full account name.
    const tooltipOf = async (target: HTMLButtonElement) => {
      jest.useFakeTimers();
      try {
        await act(async () => {
          // A pointer over the overlay button is also over the row around it.
          const row = target.closest('[data-slot="tooltip-trigger"]');
          target.dispatchEvent(new window.PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }));
          target.dispatchEvent(new window.MouseEvent('mouseover', { bubbles: true }));
          row?.dispatchEvent(new window.MouseEvent('mouseenter'));
          target.dispatchEvent(new window.MouseEvent('mousemove', { bubbles: true }));
          jest.advanceTimersByTime(300);
        });
      } finally {
        jest.useRealTimers();
      }
      const text = document.querySelector('[data-slot="tooltip-content"]')?.textContent;
      await act(async () => {
        target.closest('[data-slot="tooltip-trigger"]')?.dispatchEvent(new window.MouseEvent('mouseleave'));
        target.dispatchEvent(new window.PointerEvent('pointerout', { bubbles: true, pointerType: 'mouse' }));
      });
      return text;
    };
    expect(await tooltipOf(codexButton)).toBe('Demo account');
    expect(container.querySelector('[title]')).toBeNull();

    // A reading from the Codex CLI names its source, and says so when it has no account name.
    const withCodex = (fields: Partial<ProviderResult>) => useQuotaStore.setState({
      results: results.map((entry) => entry === codex ? { ...codex, accountLabel: undefined, ...fields } : entry),
    });
    await act(async () => withCodex({ accountSource: 'codex-cli' }));
    expect(/Codex\s*Codex CLI/.test(labelFor(provider('Codex'))?.textContent ?? '')).toBe(true);
    expect(await tooltipOf(provider('Codex'))).toBe('Read from Codex CLI. Account unknown.');
    await act(async () => withCodex({ accountSource: 'codex-cli', accountLabel: 'cli@example.com' }));
    expect(/Codex\s*cli@example.com/.test(labelFor(provider('Codex'))?.textContent ?? '')).toBe(true);
    expect(await tooltipOf(provider('Codex'))).toBe('cli@example.comRead from Codex CLI.');
    await act(async () => useQuotaStore.setState({ results }));

    await click(provider('Codex'));
    expect(provider('Codex').getAttribute('aria-expanded')).toBe('false');
    expect(bodyFor(provider('Codex'))).toBe(codexBody);
    expect(codexBody.hidden).toBe(true);
    expect(claudeBody.hidden).toBe(false);
    expect(usage().getAttribute('aria-expanded')).toBe('true');
    expect(headline()).toBe('5-Hour42%');
    expect(requests).toEqual([]);

    await click(button('button[aria-label="Refresh usage"]'));
    expect(requests.sort()).toEqual(['/api/quota/claude', '/api/quota/codex', '/api/quota/openrouter', '/api/quota/providers']);
    expect(codexBody.hidden).toBe(true);
    expect(headline()).toBe('5-Hour42%');

    await click(usage());
    const saved = dom.localStorage.getItem(name);
    if (!saved) throw new Error('UI store did not write the fold choices');
    await act(async () => {
      useUIStore.setState({ workStatusExpandedSections: {} });
      dom.localStorage.setItem(name, saved);
      await useUIStore.persist.rehydrate();
    });
    expect(usage().getAttribute('aria-expanded')).toBe('false');
    await click(usage());
    expect(bodyFor(provider('Codex')).hidden).toBe(true);
    expect(bodyFor(provider('Claude')).hidden).toBe(false);

    await act(async () => useQuotaStore.setState({ results: results.map((entry) => entry === codex ? { ...codex, usage: null } : entry) }));
    expect(findProviderButton('Codex')).toBeUndefined();
    expect(container.textContent).toContain('CodexNo rate limits reported.');
    await act(async () => useQuotaStore.setState({ results }));
    expect(bodyFor(provider('Codex')).hidden).toBe(true);
    expect(headline()).toBe('5-Hour42%');
  } finally {
    await close();
    network.mockRestore();
    useUIStore.persist.setOptions({ storage });
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
    useConfigStore.setState({ currentProviderId: previousProvider });
  }
});

test('initial visible usage waits for readiness, then runs ahead of queued background metadata', async () => {
  const dom = installHookTestDom();
  const locationDescriptor = Object.getOwnPropertyDescriptor(window, 'location');
  Object.defineProperty(window, 'location', { configurable: true, value: { protocol: 'http:' } });
  const root = createRoot(dom.container);
  const WorkStatusUsageSection = await loadUsageSection();
  const previousInitialized = useConfigStore.getState().isInitialized;
  const order: string[] = [];
  const release: Array<() => void> = [];
  const occupied = Array.from({ length: getBackgroundNetworkState().limit }, () =>
    runBackgroundNetworkTask(() => new Promise<void>((resolve) => release.push(resolve))),
  );
  const metadata = runBackgroundNetworkTask(async () => { order.push('metadata'); });
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {
    order.push('usage');
  });
  try {
    useConfigStore.setState({ isInitialized: false });
    await act(async () => root.render(<I18nProvider><WorkStatusUsageSection /></I18nProvider>));
    expect(load.mock.calls.length).toBe(0);
    await act(async () => useConfigStore.setState({ isInitialized: true }));
    expect(load.mock.calls.length).toBe(0);
    await act(async () => {
      for (const resolve of release) resolve();
      await Promise.all([...occupied, metadata]);
    });
    expect(order).toEqual(['usage', 'metadata']);
    expect(load.mock.calls.length).toBe(1);
    expect(getBackgroundNetworkState().active).toBe(0);
  } finally {
    for (const resolve of release) resolve();
    await Promise.all([...occupied, metadata]);
    await act(async () => root.unmount());
    load.mockRestore();
    useConfigStore.setState({ isInitialized: previousInitialized });
    if (locationDescriptor) Object.defineProperty(window, 'location', locationDescriptor);
    else Reflect.deleteProperty(window, 'location');
    dom.restore();
  }
});
