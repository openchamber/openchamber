import { afterAll, expect, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { z } from 'zod';

const browser = new Window({ url: 'http://localhost/' });
Object.assign(globalThis, {
  window: browser,
  document: browser.document,
  navigator: browser.navigator,
  localStorage: browser.localStorage,
  Node: browser.Node,
  Element: browser.Element,
  HTMLElement: browser.HTMLElement,
  HTMLInputElement: browser.HTMLInputElement,
  Event: browser.Event,
  FocusEvent: browser.FocusEvent,
  CustomEvent: browser.CustomEvent,
  MutationObserver: browser.MutationObserver,
  ResizeObserver: browser.ResizeObserver,
  getComputedStyle: browser.getComputedStyle.bind(browser),
  requestAnimationFrame: browser.requestAnimationFrame.bind(browser),
  cancelAnimationFrame: browser.cancelAnimationFrame.bind(browser),
  IS_REACT_ACT_ENVIRONMENT: true,
});

// Before the imports: the OpenCode client keeps the fetch it finds at load.
const fetchSpy = spyOn(globalThis, 'fetch');

const { act } = await import('react');
const { createRoot } = await import('react-dom/client');
const { I18nProvider } = await import('@/lib/i18n');
const { useRoutingStore } = await import('@/stores/useRoutingStore');
const { ClassificationProvidersPage } = await import('./ClassificationProvidersPage');

afterAll(() => {
  fetchSpy.mockRestore();
  browser.close();
});

const sources = ['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'copilot', 'gemini', 'typesafe', 'custom'];

interface SavedCustomEndpoint {
  url: string;
  model: string;
  keyPresent: boolean;
  pinned: boolean;
  format?: 'decisions';
}

const customEndpointPutSchema = z.object({
  url: z.string(),
  model: z.string(),
  key: z.string().nullable().optional(),
  format: z.literal('decisions').optional(),
});

const waitForRoutingLoad = (): Promise<void> => {
  if (useRoutingStore.getState().loaded) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = useRoutingStore.subscribe((state) => {
      if (state.loaded) {
        unsubscribe();
        resolve();
      }
    });
  });
};

const waitForNextStoreUpdate = (): Promise<void> => new Promise((resolve) => {
  const unsubscribe = useRoutingStore.subscribe(() => {
    unsubscribe();
    resolve();
  });
});

const setInputValue = (input: HTMLInputElement, value: string) => {
  const setter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, 'value')?.set;
  setter?.call(input, value);
  input.dispatchEvent(new Event('input', { bubbles: true }));
};

/** Renders the page with Gemini usable or not and returns its text and container. */
const renderPage = async (geminiUsable: boolean) => {
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/routing' && request.method === 'GET') {
      return Response.json({
        available: true,
        autoReady: false,
        jevAvailable: true,
        tokenPresent: false,
        geminiKeyPresent: false,
        jevSource: 'zen-free',
        config: null,
        builtins: [],
        classification: {
          selected: geminiUsable ? 'gemini' : 'zen-promo',
          effective: geminiUsable ? 'gemini' : 'zen-promo',
          sources: sources.map((id) => ({ id, usable: id === 'off' || id === 'zen-promo' || (geminiUsable && id === 'gemini') })),
        },
      });
    }
    if (pathname.startsWith('/api/routing')) throw new Error(`Unexpected request: ${request.method} ${pathname}`);
    // The directory store the page pulls in lists sessions; none matter here.
    if (pathname === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });

  useRoutingStore.getState().resetForRuntime();
  const loaded = waitForRoutingLoad();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<I18nProvider><ClassificationProvidersPage titleLeading={null} onOpenProvider={() => {}} /></I18nProvider>);
  });
  await act(async () => { await loaded; });
  const text = container.textContent ?? '';
  const keyField = container.querySelector('input[aria-label="Gemini API key"]');
  await act(async () => root.unmount());
  container.remove();
  return { text, keyField };
};

const FREE_TIER = 'On Google\'s free tier, Google may use the requests to improve its products.';

test('offers Google Gemini as a source and a field for its own key', async () => {
  const { text, keyField } = await renderPage(true);
  expect(text).toContain('Google Gemini');
  expect(text).toContain('not Jev');
  expect(text).toContain(FREE_TIER);
  expect(keyField).not.toBeNull();
});

// Saving a key selects Gemini, so the free-tier note must show before there is one.
test('shows what Gemini is and the free-tier note before a key is saved', async () => {
  const { text, keyField } = await renderPage(false);
  expect(text).toContain('not Jev');
  expect(text).toContain(FREE_TIER);
  expect(text).toContain('No Gemini key here');
  expect(keyField).not.toBeNull();
});

test('offers Copilot setup before a connection exists', async () => {
  const { text } = await renderPage(false);
  expect(text).toContain('GitHub Copilot');
  expect(text).toContain('No GitHub Copilot connection in OpenCode.');
  expect(text).toContain('Open GitHub Copilot');
});

test('selects Copilot, tests its native model, and explains a refused login', async () => {
  let selected = 'off';
  let refused = false;
  let finishTest: (() => void) | null = null;
  const state = () => ({
    available: true, autoReady: false, jevAvailable: selected === 'copilot',
    tokenPresent: false, geminiKeyPresent: false, jevSource: 'zen-free', config: null, builtins: [],
    classification: {
      selected, effective: selected === 'copilot' ? 'copilot' : null,
      sources: sources.map((id) => ({ id, usable: id === 'off' || id === 'copilot' })),
    },
  });
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const path = new URL(request.url).pathname;
    if (path === '/api/routing' && request.method === 'GET') return Response.json(state());
    if (path === '/api/routing/classifier' && request.method === 'PUT') {
      selected = z.object({ source: z.literal('copilot') }).parse(await request.json()).source;
      return Response.json(state());
    }
    if (path === '/api/routing/classifier/test' && request.method === 'POST') {
      finishTest?.();
      return Response.json(refused
        ? { ok: false, reason: 'http', status: 403, source: 'copilot', model: 'microsoft-decision-1-1' }
        : { ok: true, source: 'copilot', model: 'microsoft-decision-1-1', ms: 12 });
    }
    if (path === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });
  useRoutingStore.getState().resetForRuntime();
  const loaded = waitForRoutingLoad();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    await act(async () => {
      root.render(<I18nProvider><ClassificationProvidersPage titleLeading={null} onOpenProvider={() => {}} /></I18nProvider>);
    });
    await act(async () => { await loaded; });
    const option = Array.from(container.querySelectorAll<HTMLElement>('[role="button"]'))
      .find((element) => element.textContent?.startsWith('GitHub Copilot'));
    expect(option).toBeDefined();
    const saved = waitForNextStoreUpdate();
    await act(async () => { option!.click(); });
    await act(async () => { await saved; });
    expect(option!.getAttribute('aria-pressed')).toBe('true');
    expect(selected).toBe('copilot');
    const section = option!.closest('section')!;
    const testButton = Array.from(section.querySelectorAll('button')).find((button) => button.textContent?.trim() === 'Test')!;
    const nextTestCall = () => new Promise<void>((resolve) => { finishTest = resolve; });
    const firstTest = nextTestCall();
    await act(async () => { testButton.click(); });
    await act(async () => { await firstTest; });
    expect(section.textContent).toContain('Works: GitHub Copilot answered with microsoft-decision-1-1');
    refused = true;
    const refusedTest = nextTestCall();
    await act(async () => { testButton.click(); });
    await act(async () => { await refusedTest; });
    const status = section.querySelector('[role="status"]')?.textContent ?? '';
    expect(status).toContain('GitHub Copilot refused access');
    expect(status).toContain('decision-model access in OpenCode');
    expect(status).not.toContain('Check the API key');
  } finally {
    await act(async () => root.unmount());
    container.remove();
  }
});

test('saves and tests custom endpoint format, mapping System One back to absence', async () => {
  const calls: Array<{ method: string; pathname: string; body: unknown }> = [];
  let resolvePendingTest: (() => void) | null = null;
  const nextTestCall = () => new Promise<void>((resolve) => {
    resolvePendingTest = resolve;
  });
  let savedCustomEndpoint: SavedCustomEndpoint | null = {
    url: 'https://gateway.example.com/v1/decisions',
    model: 'openai/gpt-5-mini',
    keyPresent: true,
    pinned: false,
    format: 'decisions',
  };

  const routingState = () => ({
    available: true,
    autoReady: false,
    jevAvailable: true,
    tokenPresent: false,
    geminiKeyPresent: false,
    customEndpoint: savedCustomEndpoint,
    jevSource: 'zen-free',
    config: null,
    builtins: [],
    classification: {
      selected: 'custom',
      effective: 'custom',
      sources: sources.map((id) => ({ id, usable: id === 'off' || id === 'custom' })),
    },
  });

  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/routing' && request.method === 'GET') {
      return Response.json(routingState());
    }
    if (pathname === '/api/routing/classifier/custom' && request.method === 'PUT') {
      const rawBody: unknown = await request.json();
      const body = customEndpointPutSchema.parse(rawBody);
      calls.push({ method: 'PUT', pathname, body: rawBody });
      const nextEndpoint: SavedCustomEndpoint = {
        url: body.url,
        model: body.model,
        keyPresent: Boolean(body.key || savedCustomEndpoint?.keyPresent),
        pinned: false,
      };
      if (body.format) nextEndpoint.format = body.format;
      savedCustomEndpoint = nextEndpoint;
      return Response.json(routingState());
    }
    if (pathname === '/api/routing/classifier/test' && request.method === 'POST') {
      const body = await request.json();
      calls.push({ method: 'POST', pathname, body });
      const resolve = resolvePendingTest;
      resolvePendingTest = null;
      resolve?.();
      return Response.json({ ok: true, source: 'custom', model: 'openai/gpt-5-mini', ms: 42 });
    }
    if (pathname === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });

  useRoutingStore.getState().resetForRuntime();
  const loaded = waitForRoutingLoad();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<I18nProvider><ClassificationProvidersPage titleLeading={null} onOpenProvider={() => {}} /></I18nProvider>);
  });
  await act(async () => { await loaded; });

  const buttonByText = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll('button')).find((button) => button.textContent?.trim() === label) ?? null;
  const formatGroup = container.querySelector('[role="group"][aria-label="API format"]');
  expect(formatGroup).not.toBeNull();
  const systemOneChip = buttonByText(formatGroup!, 'System One');
  const decisionsChip = buttonByText(formatGroup!, 'Decisions');
  expect(decisionsChip?.getAttribute('aria-pressed')).toBe('true');
  expect(systemOneChip?.getAttribute('aria-pressed')).toBe('false');

  const customSection = formatGroup!.closest('section')!;
  const testButton = buttonByText(customSection, 'Test');
  expect(testButton).not.toBeNull();
  const firstTestCall = nextTestCall();
  await act(async () => { testButton!.click(); });
  await act(async () => { await firstTestCall; });
  expect(calls.at(-1)).toEqual({
    method: 'POST',
    pathname: '/api/routing/classifier/test',
    body: { custom: { url: 'https://gateway.example.com/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' } },
  });

  const saveButton = buttonByText(customSection, 'Save');
  const firstSave = waitForNextStoreUpdate();
  await act(async () => { saveButton!.click(); });
  await act(async () => { await firstSave; });
  expect(calls.at(-1)).toEqual({
    method: 'PUT',
    pathname: '/api/routing/classifier/custom',
    body: { url: 'https://gateway.example.com/v1/decisions', model: 'openai/gpt-5-mini', format: 'decisions' },
  });

  // Switching to System One omits `format` from both Save and Test payloads.
  const urlInput = customSection.querySelector<HTMLInputElement>('input[aria-label="Endpoint URL"]');
  expect(urlInput).not.toBeNull();
  await act(async () => {
    systemOneChip!.click();
    setInputValue(urlInput!, 'https://jev.example.com/v1/systemone');
  });
  const secondTestCall = nextTestCall();
  await act(async () => { testButton!.click(); });
  await act(async () => { await secondTestCall; });
  expect(calls.at(-1)).toEqual({
    method: 'POST',
    pathname: '/api/routing/classifier/test',
    body: { custom: { url: 'https://jev.example.com/v1/systemone', model: 'openai/gpt-5-mini' } },
  });

  const secondSave = waitForNextStoreUpdate();
  await act(async () => { saveButton!.click(); });
  await act(async () => { await secondSave; });
  expect(calls.at(-1)).toEqual({
    method: 'PUT',
    pathname: '/api/routing/classifier/custom',
    body: { url: 'https://jev.example.com/v1/systemone', model: 'openai/gpt-5-mini' },
  });

  await act(async () => root.unmount());
  container.remove();
});

// A server from before the Decisions format sends a saved endpoint without a
// `format` field; it must open with System One selected, on that dialect.
test('selects System One for a custom endpoint saved before the Decisions format', async () => {
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/routing' && request.method === 'GET') {
      return Response.json({
        available: true,
        autoReady: false,
        jevAvailable: true,
        tokenPresent: false,
        geminiKeyPresent: false,
        customEndpoint: { url: 'https://jev.example.com/v1/systemone', model: 'jev-latest', keyPresent: true, pinned: false },
        jevSource: 'zen-free',
        config: null,
        builtins: [],
        classification: {
          selected: 'custom',
          effective: 'custom',
          sources: sources.map((id) => ({ id, usable: id === 'off' || id === 'custom' })),
        },
      });
    }
    if (pathname === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });

  useRoutingStore.getState().resetForRuntime();
  const loaded = waitForRoutingLoad();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<I18nProvider><ClassificationProvidersPage titleLeading={null} onOpenProvider={() => {}} /></I18nProvider>);
  });
  await act(async () => { await loaded; });

  const buttonByText = (scope: ParentNode, label: string) => Array.from(scope.querySelectorAll('button')).find((button) => button.textContent?.trim() === label) ?? null;
  const formatGroup = container.querySelector('[role="group"][aria-label="API format"]');
  expect(formatGroup).not.toBeNull();
  expect(buttonByText(formatGroup!, 'System One')?.getAttribute('aria-pressed')).toBe('true');
  expect(buttonByText(formatGroup!, 'Decisions')?.getAttribute('aria-pressed')).toBe('false');
  const urlInput = formatGroup!.closest('section')!.querySelector<HTMLInputElement>('input[aria-label="Endpoint URL"]');
  expect(urlInput?.value).toBe('https://jev.example.com/v1/systemone');

  await act(async () => root.unmount());
  container.remove();
});

// An administrator's pin is read-only; it still names the format requests go out in.
const pinnedFormatCases: Array<[SavedCustomEndpoint['format'], string]> = [
  ['decisions', 'Decisions'],
  [undefined, 'System One'],
];

for (const [format, label] of pinnedFormatCases) test(`shows the pinned endpoint format ${label} read-only`, async () => {
  const pinnedEndpoint: SavedCustomEndpoint = { url: 'https://gateway.example.com/v1/decisions', model: 'openai/gpt-5-mini', keyPresent: true, pinned: true };
  if (format) pinnedEndpoint.format = format;
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/routing' && request.method === 'GET') {
      return Response.json({
        available: true,
        autoReady: false,
        jevAvailable: true,
        tokenPresent: false,
        geminiKeyPresent: false,
        enterpriseMode: true,
        customEndpoint: pinnedEndpoint,
        jevSource: 'zen-free',
        config: null,
        builtins: [],
        classification: {
          selected: 'custom',
          effective: 'custom',
          sources: sources.map((id) => ({ id, usable: id === 'off' || id === 'custom' })),
        },
      });
    }
    if (pathname === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });

  useRoutingStore.getState().resetForRuntime();
  const loaded = waitForRoutingLoad();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  await act(async () => {
    root.render(<I18nProvider><ClassificationProvidersPage titleLeading={null} onOpenProvider={() => {}} /></I18nProvider>);
  });
  await act(async () => { await loaded; });

  const pinnedNote = Array.from(container.querySelectorAll('p')).find((node) => node.textContent?.startsWith('Set on the server:'));
  expect(pinnedNote).toBeDefined();
  const pinnedSection = pinnedNote!.closest('section')!;
  expect(pinnedSection.textContent).toContain(`API format${label}`);
  expect(pinnedSection.querySelector('input')).toBeNull();
  expect(pinnedSection.querySelector('[role="group"][aria-label="API format"]')).toBeNull();

  await act(async () => root.unmount());
  container.remove();
});
