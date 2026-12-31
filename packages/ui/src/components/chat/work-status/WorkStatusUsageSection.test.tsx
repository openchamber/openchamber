import { expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { Window } from 'happy-dom';
import { createJSONStorage } from 'zustand/middleware';
import { I18nProvider } from '@/lib/i18n';
import { getBackgroundNetworkState, runBackgroundNetworkTask } from '@/lib/background-network';
import { useConfigStore } from '@/stores/useConfigStore';
import { quotaScopeKey, quotaScopeOf, useQuotaStore, type QuotaScope } from '@/stores/useQuotaStore';
import { useUIStore } from '@/stores/useUIStore';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import type { ProviderResult } from '@/types';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';

// Base UI reads the DOM environment when its module loads, so the section is
// imported after a test installs its DOM, never at file load.
const seedScope = (partial: Partial<QuotaScope>) => useQuotaStore.setState((state) => ({
  scopes: { ...state.scopes, [quotaScopeKey(null)]: { ...quotaScopeOf(state), ...partial } },
}));
const loadUsageSection = async () => (await import('./WorkStatusUsageSection')).WorkStatusUsageSection;
const isRemoteLogo = (url: URL) => url.origin === 'https://models.dev' && url.pathname.startsWith('/logos/');

const withWebRuntime = async (node: React.ReactNode) => {
  const { createWebAPIs } = await import('../../../../browser/src/api/index');
  return <RuntimeAPIContext.Provider value={createWebAPIs()}><I18nProvider>{node}</I18nProvider></RuntimeAPIContext.Provider>;
};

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
    useQuotaStore.setState({ savedDropdownProviderIds: ['github-copilot'] });
    seedScope({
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
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={null} />)));
    const heading = container.querySelector('[data-work-status-heading]')?.textContent ?? '';
    expect(heading).toContain('AI Credits4.1K / 20K');
    expect(heading).not.toContain('used');
  } finally {
    await close();
    load.mockRestore();
    useQuotaStore.setState({ savedDropdownProviderIds: previousQuota.savedDropdownProviderIds, scopes: previousQuota.scopes });
    useConfigStore.setState({ currentProviderId: previousProvider });
  }
});

test('providers follow the saved order, so one dragged to the top stays there', async () => {
  const { root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const previousQuota = useQuotaStore.getState();
  const previousSections = useUIStore.getState().workStatusExpandedSections;
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  const reading = (providerId: string, providerName: string): ProviderResult => ({
    // SAFETY: both ids are built-in quota provider ids.
    providerId: providerId as ProviderResult['providerId'], providerName, ok: true, configured: true, fetchedAt: 0,
    usage: { windows: { '5h': { usedPercent: 10, remainingPercent: 90, windowSeconds: 18000, resetAfterSeconds: null, resetAt: null, resetAtFormatted: null, resetAfterFormatted: null } } },
  });
  const order = () => Array.from(container.querySelectorAll('button[aria-expanded]'))
    .map((button) => document.getElementById(button.getAttribute('aria-labelledby') ?? '')?.textContent ?? button.textContent ?? '')
    .filter((text) => /^(Claude|Codex)/.test(text))
    .map((text) => text.startsWith('Claude') ? 'claude' : 'codex');
  try {
    useUIStore.setState({ workStatusExpandedSections: { ...previousSections, usage: true } });
    useQuotaStore.setState({ savedDropdownProviderIds: ['codex', 'claude'] });
    seedScope({ results: [reading('claude', 'Claude'), reading('codex', 'Codex')] });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={null} />)));
    expect(order()).toEqual(['codex', 'claude']);
    await act(async () => { useQuotaStore.getState().orderDropdownProviders(['claude', 'codex']); });
    expect(order()).toEqual(['claude', 'codex']);
    expect(useQuotaStore.getState().savedDropdownProviderIds).toEqual(['claude', 'codex']);
  } finally {
    await close();
    load.mockRestore();
    useUIStore.setState({ workStatusExpandedSections: previousSections });
    useQuotaStore.setState({ savedDropdownProviderIds: previousQuota.savedDropdownProviderIds, scopes: previousQuota.scopes });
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
    const url = new URL(input instanceof Request ? input.url : input.toString(), dom.location.href);
    if (isRemoteLogo(url)) return new Response(null, { status: 404 });
    const path = url.pathname;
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
    useQuotaStore.setState({ savedDropdownProviderIds: dropdownProviderIds, displayMode: 'usage' });
    seedScope({ results });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection visible={false} directory={null} />)));
    await click(usage());

    // Providers start folded, each on the limit closest to running out.
    expect(labelFor(provider('Codex'))?.textContent).toBe('Codex5-Hour42%');
    expect(labelFor(provider('Claude'))?.textContent).toBe('Claude5-Hour27%');
    expect(bodyFor(provider('Codex')).hidden).toBe(true);
    expect(bodyFor(provider('Claude')).hidden).toBe(true);
    await click(provider('Codex'));
    await click(provider('Claude'));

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
          jest.advanceTimersByTime(400);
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
    const withCodex = (fields: Partial<ProviderResult>) => seedScope({
      results: results.map((entry) => entry === codex ? { ...codex, accountLabel: undefined, ...fields } : entry),
    });
    await act(async () => withCodex({ accountSource: 'codex-cli' }));
    expect(/Codex\s*Codex CLI/.test(labelFor(provider('Codex'))?.textContent ?? '')).toBe(true);
    expect(await tooltipOf(provider('Codex'))).toBe('Read from Codex CLI. Account unknown.');
    await act(async () => withCodex({ accountSource: 'codex-cli', accountLabel: 'cli@example.com' }));
    expect(/Codex\s*cli@example.com/.test(labelFor(provider('Codex'))?.textContent ?? '')).toBe(true);
    expect(await tooltipOf(provider('Codex'))).toBe('cli@example.comRead from Codex CLI.');
    await act(async () => seedScope({ results }));

    await click(provider('Codex'));
    expect(provider('Codex').getAttribute('aria-expanded')).toBe('false');
    expect(bodyFor(provider('Codex'))).toBe(codexBody);
    expect(codexBody.hidden).toBe(true);
    expect(claudeBody.hidden).toBe(false);
    expect(usage().getAttribute('aria-expanded')).toBe('true');
    expect(headline()).toBe('5-Hour42%');
    expect(requests).toEqual([]);

    await click(button('button[aria-label="Refresh usage"]'));
    expect(requests.sort()).toEqual(['/api/quota/claude', '/api/quota/claude/limit-resets', '/api/quota/codex', '/api/quota/codex/limit-resets', '/api/quota/openrouter', '/api/quota/providers']);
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

    await act(async () => seedScope({ results: results.map((entry) => entry === codex ? { ...codex, usage: null } : entry) }));
    expect(findProviderButton('Codex')).toBeUndefined();
    expect(container.textContent).toContain('CodexNo rate limits reported.');
    await act(async () => seedScope({ results }));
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

const usageWindow = {
  usedPercent: 42, remainingPercent: 58, windowSeconds: 18000,
  resetAfterSeconds: null, resetAt: null, resetAtFormatted: null, resetAfterFormatted: null,
};
const usageAnswer = (providerId: ProviderResult['providerId'], providerName: string): ProviderResult => ({
  providerId, providerName, configured: true, ok: true, fetchedAt: 123, usage: { windows: { '5h': usageWindow } },
});
const claudeWithWeekly: ProviderResult = {
  ...usageAnswer('claude', 'Claude'),
  usage: {
    windows: { '5h': usageWindow, '7d': usageWindow },
    models: { Fable: { windows: { '7d': usageWindow } } },
  },
};
const rowsUnder = (container: HTMLElement, providerName: string) => {
  const body = Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-controls]'))
    .map((candidate) => ({ name: document.getElementById(candidate.getAttribute('aria-labelledby') ?? '')?.textContent, id: candidate.getAttribute('aria-controls') }))
    .find(({ name }) => name?.startsWith(providerName));
  return Array.from(document.getElementById(body?.id ?? '')?.children ?? []).map((row) => row.textContent);
};
const chooseInDialog = async (label: string) => {
  const choice = Array.from(document.querySelectorAll('button')).find((candidate) => candidate.textContent === label);
  if (!choice) throw new Error(`Missing dialog button: ${label}`);
  await act(async () => {
    choice.click();
    choice.click();
  });
};
const spendButtonsIn = (container: HTMLElement) => Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-label^="Use a reset now"]'));
/** Each limit row under a provider with the resets its icon offers, as their accessible names. */
const resetsByRow = (container: HTMLElement, providerName: string) => {
  const body = Array.from(container.querySelectorAll<HTMLButtonElement>('button[aria-controls]'))
    .map((candidate) => ({ name: document.getElementById(candidate.getAttribute('aria-labelledby') ?? '')?.textContent, id: candidate.getAttribute('aria-controls') }))
    .find(({ name }) => name?.startsWith(providerName));
  return Array.from(document.getElementById(body?.id ?? '')?.children ?? []).map((row) => [
    row.textContent,
    ...Array.from(row.querySelectorAll('button[aria-label*="resets available"]')).map((button) => button.getAttribute('aria-label')),
  ]);
};
/** The machine a request names, from the directory header the runtime adds; null for this computer. */
const machineOfRequest = (init?: RequestInit) => {
  const directory = decodeURIComponent(new Headers(init?.headers).get('x-opencode-directory') ?? '');
  return /^\/nodes\/([0-9a-f]{12})@settings$/.exec(directory)?.[1] ?? null;
};

test('the reset list is read only while the usage section is looked at, an unreadable list costs only itself, and a reset is spent only after confirming', async () => {
  const { dom, root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const { toast } = await import('@/components/ui');
  const warned = spyOn(toast, 'warning').mockImplementation(() => 'toast');
  const failed = spyOn(toast, 'error').mockImplementation(() => 'toast');
  const succeeded = spyOn(toast, 'success').mockImplementation(() => 'toast');
  const previousUI = useUIStore.getState();
  const previousQuota = useQuotaStore.getState();
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  const endsNextYear = new Date(new Date().getFullYear() + 1, 2, 9, 12).getTime();
  const lists = {
    claude: { account: 'the-account-the-list-was-read-with', limitResets: [
      { kind: 'weekly', count: 1, expiresAt: null, spendable: true },
      { kind: 'model', model: 'Fable', count: 2, expiresAt: endsNextYear },
    ] },
    codex: { account: 'codex-account', limitResets: [{ kind: 'a kind this client does not know', count: 1, expiresAt: null }] },
  };
  const requests: string[] = [];
  const spent: Array<{ path: string; body: string }> = [];
  const unconfirmed = { code: 'RESET_UNCONFIRMED', error: 'Anthropic could not confirm the reset. Refresh usage to see whether it was used.' };
  let claudeReads = 0;
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input.toString(), dom.location.href).pathname;
    requests.push(path);
    if (init?.method === 'POST') {
      spent.push({ path, body: `${init.body}` });
      if (spent.length === 1) return Response.json({ error: 'Unauthorized' }, { status: 401 });
      if (spent.length === 2) return Response.json(unconfirmed, { status: 502 });
      lists.claude = { ...lists.claude, limitResets: lists.claude.limitResets.filter(({ kind }) => kind !== 'weekly') };
      return Response.json({ success: true });
    }
    if (path === '/api/quota/providers') return Response.json({ providers: ['claude', 'codex'] });
    if (path === '/api/quota/claude') {
      claudeReads += 1;
      return Response.json(claudeWithWeekly);
    }
    if (path === '/api/quota/codex') return Response.json(usageAnswer('codex', 'Codex'));
    if (path === '/api/quota/claude/limit-resets') return Response.json(lists.claude);
    if (path === '/api/quota/codex/limit-resets') return Response.json(lists.codex);
    throw new Error(`Unexpected request: ${path}`);
  });
  const rowsOf = (providerName: string) => resetsByRow(container, providerName);
  const spendButtons = () => spendButtonsIn(container);
  const weekly = 'Use a reset now. Weekly resets available: 1';
  const fable = 'Fable resets available: 2';

  try {
    useUIStore.setState({ workStatusExpandedSections: {} });
    useQuotaStore.setState({ savedDropdownProviderIds: ['claude', 'codex'], displayMode: 'usage' });
    seedScope({ results: [claudeWithWeekly, usageAnswer('codex', 'Codex')] });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection visible directory={null} />)));
    expect(requests.filter((path) => path.endsWith('/limit-resets'))).toEqual([]);

    await act(async () => useUIStore.setState({ workStatusExpandedSections: { usage: true } }));
    for (let turn = 0; turn < 50 && spendButtons().length === 0; turn += 1) await act(async () => { await Promise.resolve(); });

    expect(requests.filter((path) => path.endsWith('/limit-resets')).sort()).toEqual(['/api/quota/claude/limit-resets', '/api/quota/codex/limit-resets']);
    // Each reset sits on the limit it refills; the count and date live in the icon's tooltip.
    expect(rowsOf('Claude')).toEqual([['5-Hour42%'], ['Weekly42%', weekly], ['Fable · Weekly42%', fable]]);
    expect(rowsOf('Codex')).toEqual([['5-Hour42%']]);
    expect(spendButtons().length).toBe(1);

    await act(async () => spendButtons()[0]?.click());
    expect(document.body.textContent).toContain("Claude sets your weekly limit back to full right away. This uses one reset and can't be undone.");
    expect(document.querySelector('[data-slot="dialog-content"]')?.hasAttribute('data-work-status-popup')).toBe(true);
    await chooseInDialog('Cancel');
    expect(spent).toEqual([]);

    const pressAndSettle = async () => {
      const readsBefore = claudeReads;
      await act(async () => spendButtons()[0]?.click());
      await chooseInDialog('Use reset');
      for (let turn = 0; turn < 50 && claudeReads === readsBefore; turn += 1) await act(async () => { await Promise.resolve(); });
      for (let turn = 0; turn < 50 && spendButtons()[0]?.disabled; turn += 1) await act(async () => { await Promise.resolve(); });
      return claudeReads - readsBefore;
    };

    // Answered in front of the route (an expired UI session): the reset was never asked for.
    expect(await pressAndSettle()).toBe(1);
    expect(failed.mock.calls).toEqual([["Couldn't use the limit reset", { description: 'Unauthorized' }]]);
    expect(warned.mock.calls).toEqual([]);

    // The provider left the claim without a verdict: the toast must not say the reset was not used.
    expect(await pressAndSettle()).toBe(1);
    expect(warned.mock.calls).toEqual([["Couldn't confirm the limit reset", { description: unconfirmed.error }]]);
    expect(failed.mock.calls.length).toBe(1);

    await act(async () => spendButtons()[0]?.click());
    await chooseInDialog('Use reset');
    for (let turn = 0; turn < 50 && spendButtons().length > 0; turn += 1) await act(async () => { await Promise.resolve(); });
    const spend = { path: '/api/quota/claude/limit-reset/use', body: '{"kind":"weekly","account":"the-account-the-list-was-read-with"}' };
    expect(spent).toEqual([spend, spend, spend]);
    expect(succeeded.mock.calls).toEqual([['Limit reset used']]);
    expect(rowsOf('Claude')).toEqual([['5-Hour42%'], ['Weekly42%'], ['Fable · Weekly42%', fable]]);
    expect(spendButtons().length).toBe(0);
  } finally {
    await close();
    load.mockRestore();
    network.mockRestore();
    warned.mockRestore();
    failed.mockRestore();
    succeeded.mockRestore();
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
  }
});

test('a session on a paired machine reads and spends that machine\'s limit resets', async () => {
  const MACHINE = 'a1b2c3d4e5f6';
  const { dom, root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const { toast } = await import('@/components/ui');
  const succeeded = spyOn(toast, 'success').mockImplementation(() => 'toast');
  const previousUI = useUIStore.getState();
  const previousQuota = useQuotaStore.getState();
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  const asked: Array<{ method: string; path: string; machine: string | null }> = [];
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
    const path = new URL(input instanceof Request ? input.url : input.toString(), dom.location.href).pathname;
    asked.push({ method: init?.method ?? 'GET', path, machine: machineOfRequest(init) });
    if (init?.method === 'POST') return Response.json({ success: true });
    if (path === '/api/quota/claude/limit-resets') return Response.json({ account: 'machine-account', limitResets: [{ kind: 'weekly', count: 1, expiresAt: null, spendable: true }] });
    if (path === '/api/quota/claude') return Response.json(usageAnswer('claude', 'Claude'));
    throw new Error(`Unexpected request: ${path}`);
  });

  try {
    useUIStore.setState({ workStatusExpandedSections: { usage: true } });
    useQuotaStore.setState((state) => ({
      savedDropdownProviderIds: ['claude'],
      displayMode: 'usage',
      scopes: { ...state.scopes, [quotaScopeKey(MACHINE)]: { ...quotaScopeOf(state, MACHINE), results: [usageAnswer('claude', 'Claude')] } },
    }));
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection visible directory={`/nodes/${MACHINE}/Users/me/project`} />)));
    for (let turn = 0; turn < 50 && spendButtonsIn(container).length === 0; turn += 1) await act(async () => { await Promise.resolve(); });

    await act(async () => spendButtonsIn(container)[0]?.click());
    await chooseInDialog('Use reset');
    for (let turn = 0; turn < 50 && succeeded.mock.calls.length === 0; turn += 1) await act(async () => { await Promise.resolve(); });

    const resetRequests = asked.filter(({ path }) => path.includes('limit-reset'));
    expect(resetRequests.slice(0, 2)).toEqual([
      { method: 'GET', path: '/api/quota/claude/limit-resets', machine: MACHINE },
      { method: 'POST', path: '/api/quota/claude/limit-reset/use', machine: MACHINE },
    ]);
    expect(resetRequests.every(({ machine }) => machine === MACHINE)).toBe(true);
  } finally {
    await close();
    load.mockRestore();
    network.mockRestore();
    succeeded.mockRestore();
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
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
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={null} />)));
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

test('Reconnect on a local account opens Providers on this computer, not the machine Settings last targeted', async () => {
  const { dom, root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const { selectSettingsTarget, settingsTarget } = await import('@/lib/settings/machine-target');
  const previousUI = useUIStore.getState();
  const previousQuota = useQuotaStore.getState();
  const requests: string[] = [];
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const url = new URL(input instanceof Request ? input.url : input.toString(), dom.location.href);
    if (isRemoteLogo(url)) return new Response(null, { status: 404 });
    requests.push(url.pathname);
    if (url.pathname === '/api/quota/accounts/readable') return Response.json({ readable: { codex: 2 } });
    if (url.pathname === '/api/quota/accounts/usage') {
      return Response.json({ accounts: [{ providerId: 'codex', id: 'acc-1', integrationId: 'openai', label: 'Work', status: 'expired', reading: null }] });
    }
    throw new Error(`Unexpected request: ${url.pathname}`);
  });
  try {
    selectSettingsTarget('opencode', 'a1b2c3d4e5f6', null);
    useUIStore.setState({ workStatusExpandedSections: { usage: true }, isSettingsDialogOpen: false });
    useQuotaStore.setState({ savedDropdownProviderIds: ['codex'] });
    seedScope({ loadedRuntimeKey: 'test', results: [] });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory="/work/app" />)));
    for (let turn = 0; turn < 50 && !container.querySelector('button'); turn += 1) await act(async () => { await Promise.resolve(); });
    const toggle = container.querySelector<HTMLButtonElement>('button');
    if (toggle?.textContent !== 'Show all accounts') throw new Error('Missing account toggle');
    await act(async () => toggle.click());
    const reconnect = Array.from(container.querySelectorAll<HTMLButtonElement>('button'))
      .find((button) => button.getAttribute('aria-label')?.startsWith('Login expired.'));
    if (!reconnect) throw new Error(`Missing reconnect row: ${container.textContent}`);
    await act(async () => reconnect.click());
    expect(settingsTarget('opencode').machine).toBeNull();
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
    expect(useUIStore.getState().settingsProvidersOpenRequested).toBe('openai');
    expect(requests).toEqual(['/api/quota/accounts/readable', '/api/quota/accounts/usage']);
  } finally {
    await close();
    network.mockRestore();
    selectSettingsTarget('opencode', null, null);
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
  }
});

test('a refused Claude login is named over its old numbers, dated, and opens the login that was refused', async () => {
  const { root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const { UsageProviderCards } = await import('@/components/usage/UsageProviderCards');
  const { useUsageProviderGroups } = await import('@/components/usage/usageGroups');
  const PhoneUsage = () => <UsageProviderCards groups={useUsageProviderGroups(null)} displayMode="usage" timeFormatPreference="auto" />;
  const previousUI = useUIStore.getState();
  const previousQuota = useQuotaStore.getState();
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  const network = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ account: 'x', limitResets: [] }));
  // The kept numbers came from the Claude Code login, so their source must not decide where Reconnect leads.
  const refused = (loginExpired: ProviderResult['loginExpired']) => seedScope({
    loadedRuntimeKey: 'test',
    results: [{ ...usageAnswer('claude', 'Claude'), accountSource: 'claude-code', loginExpired }, usageAnswer('codex', 'Codex')],
    refreshErrors: { claude: 'Claude session expired.', codex: 'Request timed out' },
  });
  const reconnect = async () => {
    useUIStore.setState({ isSettingsDialogOpen: false, settingsProvidersOpenRequested: null });
    const row = container.querySelector<HTMLButtonElement>('button[aria-label^="Login expired."]');
    if (!row) throw new Error(`Missing reconnect row: ${container.textContent}`);
    await act(async () => row.click());
    expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
    return useUIStore.getState().settingsProvidersOpenRequested;
  };
  try {
    useUIStore.setState({ workStatusExpandedSections: { usage: true } });
    useQuotaStore.setState({ savedDropdownProviderIds: ['claude', 'codex'], displayMode: 'usage' });
    refused('claude-code');
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={null} />)));
    expect(rowsUnder(container, 'Claude')).toEqual(['Login expired. Reconnect in Providers', '5-Hour42%']);
    expect(rowsUnder(container, 'Codex')).toEqual(['5-Hour42%']);
    expect(container.textContent?.match(/Stale/g)).toEqual(['Stale']);
    expect(await reconnect()).toBe('claude-agent');
    await act(async () => refused('opencode'));
    expect(await reconnect()).toBeNull();

    await act(async () => root.render(await withWebRuntime(<PhoneUsage />)));
    expect(container.textContent?.match(/Stale/g)).toEqual(['Stale']);
    expect(container.textContent?.match(/Last successful read: /g)).toHaveLength(1);
    expect(container.textContent).toContain(new Date(123).toLocaleString('en-US'));
  } finally {
    await close();
    load.mockRestore();
    network.mockRestore();
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
  }
});

test('the account view is offered only with several readable logins, and keeps the compact reading of a provider it cannot read per login', async () => {
  const { dom, root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const { notifyCredentialChanged } = await import('@/lib/opencode/integration-catalog');
  const previousUI = useUIStore.getState();
  const previousQuota = useQuotaStore.getState();
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  let codexLogins = 1;
  const freshReading = { fetchedAt: Date.now(), planLabel: 'pro', usage: { windows: { weekly: usageWindow } } };
  const network = spyOn(globalThis, 'fetch').mockImplementation(async (input) => {
    const path = new URL(input instanceof Request ? input.url : input.toString(), dom.location.href).pathname;
    if (path === '/api/quota/accounts/readable') return Response.json({ readable: { codex: codexLogins } });
    if (path === '/api/quota/accounts/usage') {
      return Response.json({ accounts: [
        { providerId: 'claude', id: 'agent', integrationId: 'claude-agent', label: 'Claude Agent', status: 'unsupported', reading: null },
        { providerId: 'codex', id: 'a', integrationId: 'openai', label: 'Personal', status: 'fresh', reading: freshReading },
        { providerId: 'codex', id: 'b', integrationId: 'openai', label: 'Work', status: 'fresh', reading: freshReading },
      ] });
    }
    if (path.endsWith('/limit-resets')) return Response.json({ account: 'x', limitResets: [] });
    throw new Error(`Unexpected request: ${path}`);
  });
  const toggle = () => container.querySelector<HTMLButtonElement>('button[aria-label="Show all accounts"]');
  const settle = async () => {
    for (let turn = 0; turn < 20; turn += 1) await act(async () => { await Promise.resolve(); });
  };
  try {
    useUIStore.setState({ workStatusExpandedSections: { usage: true } });
    useQuotaStore.setState({ savedDropdownProviderIds: ['claude', 'codex'], displayMode: 'usage' });
    seedScope({ loadedRuntimeKey: 'test', results: [usageAnswer('claude', 'Claude'), usageAnswer('codex', 'Codex')] });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection visible directory={null} />)));
    await settle();
    expect(toggle()).toBeNull();

    codexLogins = 2;
    await act(async () => notifyCredentialChanged());
    await settle();
    await act(async () => toggle()?.click());
    await settle();
    expect(toggle()?.getAttribute('aria-pressed')).toBe('true');
    expect(rowsUnder(container, 'Claude')).toEqual(['5-Hour42%']);
    expect(rowsUnder(container, 'Codex')).toEqual(['Personal·pro', 'Weekly42%', 'Work·pro', 'Weekly42%']);
    expect(container.textContent).not.toContain('Account usage unavailable');
  } finally {
    await close();
    load.mockRestore();
    network.mockRestore();
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
  }
});

test('a paired machine session offers no account view, since that machine refuses the account read', async () => {
  const { root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const previousQuota = useQuotaStore.getState();
  const machine = 'a1b2c3d4e5f6';
  try {
    useQuotaStore.setState((state) => ({
      savedDropdownProviderIds: ['codex'],
      scopes: { ...state.scopes, [quotaScopeKey(machine)]: { ...quotaScopeOf(state, machine), loadedRuntimeKey: 'test', results: [] } },
    }));
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={`/nodes/${machine}/home/me/app`} />)));
    expect(container.textContent).not.toContain('Show all accounts');
  } finally {
    await close();
    useQuotaStore.setState(previousQuota);
  }
});

test("picking relative reset times turns the row's clock time into a countdown", async () => {
  const { root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const previousQuota = useQuotaStore.getState();
  const previousUI = useUIStore.getState();
  const previousProvider = useConfigStore.getState().currentProviderId;
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  try {
    useUIStore.setState({ workStatusExpandedSections: { usage: true } });
    useConfigStore.setState({ currentProviderId: 'openai' });
    useQuotaStore.setState({ savedDropdownProviderIds: ['codex'], displayMode: 'usage', resetDisplay: 'absolute' });
    seedScope({
      results: [{
        providerId: 'codex',
        providerName: 'Codex',
        ok: true,
        configured: true,
        fetchedAt: 0,
        usage: { windows: { '5h': {
          usedPercent: 40,
          remainingPercent: 60,
          windowSeconds: 5 * 60 * 60,
          resetAfterSeconds: null,
          resetAt: Date.now() + (2 * 60 + 30) * 60_000,
          resetAtFormatted: null,
          resetAfterFormatted: null,
        } } },
      }],
    });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={null} />)));
    expect(container.textContent ?? '').not.toContain('in 2h');

    await act(async () => useQuotaStore.getState().setResetDisplay('relative'));
    expect(/in 2h (29|30)m/.test(container.textContent ?? '')).toBe(true);
  } finally {
    await close();
    load.mockRestore();
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
    useConfigStore.setState({ currentProviderId: previousProvider });
  }
});

test('a long folded provider name can shrink so it truncates before the value', async () => {
  const { root, container, close } = mountUsage();
  const WorkStatusUsageSection = await loadUsageSection();
  const previousQuota = useQuotaStore.getState();
  const previousUI = useUIStore.getState();
  const load = spyOn(useQuotaStore.getState(), 'ensureLoadedForRuntime').mockImplementation(async () => {});
  try {
    useUIStore.setState({ workStatusExpandedSections: { usage: true } });
    useQuotaStore.setState({ savedDropdownProviderIds: ['ext-codebuddy-usage'] });
    seedScope({
      extensionProviders: [{ id: 'ext-codebuddy-usage', name: 'CodeBuddy Usage', icon: 'cup', guestId: 'codebuddy-usage', providers: [] }],
      results: [usageAnswer('ext-codebuddy-usage', 'CodeBuddy Usage')],
    });
    await act(async () => root.render(await withWebRuntime(<WorkStatusUsageSection directory={null} />)));
    const name = Array.from(container.querySelectorAll('span')).find((candidate) => candidate.textContent === 'CodeBuddy Usage');
    expect(name).toBeDefined();
    expect(name?.className).toContain('min-w-0');
    expect(name?.className).not.toContain('shrink-0');
  } finally {
    await close();
    load.mockRestore();
    useUIStore.setState(previousUI);
    useQuotaStore.setState(previousQuota);
  }
});
