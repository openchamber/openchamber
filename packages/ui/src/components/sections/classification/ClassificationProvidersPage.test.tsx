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
const { routingStoreForMachine, useRoutingStore } = await import('@/stores/useRoutingStore');
const { parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
const { selectSettingsTarget, useSettingsTarget } = await import('@/lib/settings/machine-target');
const { useSettingsRuntimeContext } = await import('@/hooks/useSettingsRuntimeContext');
const { useSettingsSearchAvailability } = await import('@/lib/settings/search-availability');
const { buildSettingsSearchResults } = await import('@/lib/settings/search');
const { testClassifier } = await import('@/lib/routing/routingApi');
const { ClassificationTarget, useClassificationTarget } = await import('./classification-target');
const { ClassificationProvidersPage } = await import('./ClassificationProvidersPage');

afterAll(() => {
  fetchSpy.mockRestore();
  browser.close();
});

const sources = ['off', 'zen-promo', 'zen-key', 'openrouter', 'vercel', 'gemini', 'typesafe', 'custom'];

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

const waitForRoutingLoad = (store = useRoutingStore): Promise<void> => {
  if (store.getState().loaded) return Promise.resolve();
  return new Promise((resolve) => {
    const unsubscribe = store.subscribe((state) => {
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
const renderPage = async (geminiUsable: boolean, options?: { model: 'gemini-decision-1' | 'gemini-decision-2' }) => {
  const putModels: unknown[] = [];
  let model = options?.model;
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    const savingModel = pathname === '/api/routing/classifier/gemini/model' && request.method === 'PUT';
    if (savingModel) {
      const body: unknown = await request.json();
      putModels.push(body);
      model = z.object({ model: z.enum(['gemini-decision-1', 'gemini-decision-2']) }).parse(body).model;
    }
    if (savingModel || (pathname === '/api/routing' && request.method === 'GET')) {
      return Response.json({
        geminiModel: model,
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
  const buttons = Array.from(container.querySelectorAll<HTMLButtonElement>('[role="group"][aria-label="Gemini decision model"] button'));
  const selectedBefore = buttons.find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent;
  if (options) {
    const next = waitForNextStoreUpdate();
    const button = buttons.find((item) => item.textContent === 'Decision 2');
    if (!button) throw new Error('Decision 2 is missing');
    await act(async () => { button.click(); await next; });
  }
  const selectedAfter = buttons.find((button) => button.getAttribute('aria-pressed') === 'true')?.textContent;
  await act(async () => root.unmount());
  container.remove();
  return { text, keyField, selectedBefore, selectedAfter, putModels };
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

test('switches the Gemini decision model without changing the provider or key', async () => {
  const result = await renderPage(true, { model: 'gemini-decision-1' });
  expect(result.selectedBefore).toBe('Decision 1');
  expect(result.selectedAfter).toBe('Decision 2');
  expect(result.putModels).toEqual([{ model: 'gemini-decision-2' }]);
});

const geminiRoutingState = (geminiModel?: string) => ({
  available: true,
  autoReady: false,
  jevAvailable: true,
  tokenPresent: false,
  geminiKeyPresent: true,
  geminiModel,
  jevSource: 'zen-free',
  config: null,
  builtins: [],
  classification: { selected: 'gemini', effective: 'gemini', sources: sources.map((id) => ({ id, usable: id === 'off' || id === 'gemini' })) },
});

for (const late of [false, true]) test(`drops the old model's test ${late ? 'reply that arrives after' : 'result on'} a model switch`, async () => {
  let model = 'gemini-decision-1';
  let resolveReply: (response: Response) => void = () => {};
  const reply = new Promise<Response>((resolve) => { resolveReply = resolve; });
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/routing/classifier/test') return (await reply).clone();
    if (pathname === '/api/routing/classifier/gemini/model') model = 'gemini-decision-2';
    if (pathname.startsWith('/api/routing')) return Response.json(geminiRoutingState(model));
    if (pathname === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });
  const answer = () => act(async () => {
    const sameReply = testClassifier();
    resolveReply(Response.json({ ok: true, source: 'gemini', model: 'gemini-decision-1', ms: 42 }));
    await sameReply;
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
  const button = (label: string) => Array.from(container.querySelectorAll('button')).find((item) => item.textContent?.trim() === label);
  const status = () => container.querySelector('[role="status"]')?.textContent;

  await act(async () => { button('Test')!.click(); });
  if (!late) {
    await answer();
    expect(status()).toContain('gemini-decision-1');
  }
  const saved = waitForNextStoreUpdate();
  await act(async () => { button('Decision 2')!.click(); await saved; });
  if (late) await answer();
  expect(button('Decision 2')?.getAttribute('aria-pressed')).toBe('true');
  expect(status()).toBe('');
  expect(button('Test')?.disabled).toBe(false);

  await act(async () => root.unmount());
  container.remove();
});

const machine = '123456abcdef';
const skewCases: Array<{ name: string; hub?: string; remote?: string; remoteEnterprise?: boolean; found: boolean }> = [
  { name: 'an older machine behind a newer server', hub: 'gemini-decision-1', found: false },
  { name: 'a newer machine behind an older server', remote: 'gemini-decision-2', found: true },
  { name: 'a machine in enterprise mode', hub: 'gemini-decision-1', remote: 'gemini-decision-1', remoteEnterprise: true, found: false },
];

for (const { name, hub, remote, remoteEnterprise = false, found } of skewCases) test(`search offers the Gemini model choice exactly when the page shows it: ${name}`, async () => {
  fetchSpy.mockImplementation(async (input, init) => {
    const request = new Request(input instanceof Request ? input : new URL(input, window.location.href), init);
    const pathname = new URL(request.url).pathname;
    if (pathname === '/api/routing') return Response.json(geminiRoutingState(hub));
    if (pathname === '/api/config/machine-classification') return Response.json({ ...geminiRoutingState(remote), enterpriseMode: remoteEnterprise });
    if (pathname === '/api/session') return Response.json({ data: [], cursor: { previous: null, next: null } });
    return Response.json({}, { status: 404 });
  });
  const marks = parseNodeMarks([{ id: machine, state: 'complete', conflicts: 0, reach: 'online', projects: [] }]);
  if (!marks?.length) throw new Error('Machine fixture is invalid');

  let results: string[] = [];
  const Search = () => {
    const runtimeCtx = useSettingsSearchAvailability(useSettingsRuntimeContext(false, false), true);
    results = buildSettingsSearchResults({ query: 'gemini decision 2', runtimeCtx, t: (key) => key, getPageTitle: (page) => page }).map((result) => result.id);
    return null;
  };
  const ProvidersTarget = () => {
    const target = useSettingsTarget('opencode');
    return (
      <ClassificationTarget.Provider value={useClassificationTarget(target.machine, target.routeDirectory)}>
        <ClassificationProvidersPage titleLeading={null} onOpenProvider={() => {}} />
      </ClassificationTarget.Provider>
    );
  };

  const previousNodes = useNodesStore.getState();
  useRoutingStore.getState().resetForRuntime();
  const store = routingStoreForMachine(machine);
  store.getState().resetForRuntime();
  const container = document.createElement('div');
  document.body.appendChild(container);
  const root = createRoot(container);
  try {
    previousNodes.applyMarks(marks);
    selectSettingsTarget('opencode', machine, null);
    const loaded = waitForRoutingLoad(store);
    // Another Settings page is open: only the search asks for the machine's state.
    await act(async () => { root.render(<I18nProvider><Search /></I18nProvider>); });
    await act(async () => { await loaded; });
    expect(results.includes('providers.classification.geminiModel')).toBe(found);

    await act(async () => { root.render(<I18nProvider><Search /><ProvidersTarget /></I18nProvider>); });
    expect(container.querySelector('[data-settings-item="providers.classification.geminiModel"]') !== null).toBe(found);
  } finally {
    await act(async () => root.unmount());
    container.remove();
    selectSettingsTarget('opencode', null, null);
    useNodesStore.setState(previousNodes);
  }
});

test('hides the model choice on an older server', async () => {
  expect((await renderPage(true)).selectedBefore).toBeUndefined();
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
