import { afterEach, beforeEach, describe, expect, jest, mock, test } from 'bun:test';

type RequestContext = { directory: string | null; sessionId: string | null };
type Listener = (event: { type: string } & Record<string, unknown>) => void;

const posted: Array<{ requestId: string; ok: boolean; data?: unknown; error?: string }> = [];
const claims: string[] = [];
let captureResultStatus = 200;
const resultPaths: string[] = [];
/** Flipped to false to play the client that lost the race for a request. */
let grantClaims = true;
let listener: Listener | null = null;

mock.module('@/lib/runtime-fetch', () => ({
  runtimeFetch: mock(async (path: string, init?: { body?: string }) => {
    const body = JSON.parse(init?.body ?? '{}');
    if (path.endsWith('/claim')) {
      claims.push(body.requestId);
      return { ok: true, status: 200, json: async () => ({ granted: grantClaims }) };
    }
    resultPaths.push(path);
    posted.push(body);
    const status = path.endsWith('/capture-result') ? captureResultStatus : 200;
    return { ok: status === 200, status };
  }),
}));
mock.module('@/lib/openchamberEvents', () => ({
  subscribeOpenchamberEvents: (handler: Listener) => {
    listener = handler;
    return () => { listener = null; };
  },
}));

const {
  registerBrowserCloser,
  registerBrowserController,
  registerBrowserOpener,
  registerSleepingBrowserTab,
  setShownBrowserTab,
} = await import('./controlClient');

/** A request from an older server or a caller with no session. */
const UNKNOWN_CONTEXT: RequestContext = { directory: null, sessionId: null };
/** The project every tab below lives in unless a test says otherwise. */
const REPO = '/repo';

/** Registrations are module-global, so every test unwinds its own. */
const cleanups: Array<() => void> = [];

const emitOpen = (
  parameters: Record<string, unknown>,
  context: RequestContext = UNKNOWN_CONTEXT,
  preferredConnectionId: string | null = null,
  timeoutMs: number | null = null,
): void => {
  listener?.({ type: 'browser-control-request', requestId: 'req-1', action: 'browser.open', parameters, context, timeoutMs, preferredConnectionId });
};

const emit = (
  action: string,
  parameters: Record<string, unknown>,
  context: RequestContext = UNKNOWN_CONTEXT,
  preferredConnectionId: string | null = null,
  timeoutMs: number | null = null,
): void => {
  listener?.({ type: 'browser-control-request', requestId: 'req-1', action, parameters, context, timeoutMs, preferredConnectionId });
};

const CLOCK_STEP_MS = 10;

/** Moves the paused clock in small steps, letting the client's pending work run between them. */
const wait = async (ms: number): Promise<void> => {
  for (let elapsed = 0; elapsed <= ms; elapsed += CLOCK_STEP_MS) {
    for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
    if (elapsed < ms) jest.advanceTimersByTime(CLOCK_STEP_MS);
  }
};

beforeEach(() => { jest.useFakeTimers(); });
afterEach(() => { jest.useRealTimers(); });

/** An Electron renderer's window: the only host that can drive a page. */
const desktopWindow = () => Object.assign(new EventTarget(), { __OPENCHAMBER_ELECTRON__: {} });

/** A mounted tab that records the actions it ran. */
const tab = (
  tabId: string,
  ran: string[],
  { directory = REPO, ownerSessionId = null }: { directory?: string; ownerSessionId?: string | null } = {},
) => registerBrowserController({
  tabId,
  directory,
  ownerSessionId,
  describe: () => ({ title: `Title ${tabId}`, url: `https://${tabId}.test/` }),
  run: async (action) => { ran.push(`${tabId}:${action}`); return { url: `https://${tabId}.test/` }; },
});

const resetRequests = (): void => {
  posted.length = 0;
  claims.length = 0;
  resultPaths.length = 0;
  captureResultStatus = 200;
  grantClaims = true;
  setShownBrowserTab(REPO, null);
};

test('answers a rejected screenshot delivery with a small error for the same request', async () => {
  resetRequests();
  captureResultStatus = 413;
  const ran: string[] = [];
  const remove = tab('capture-tab', ran);
  try {
    emit('browser.capture', { tabId: 'capture-tab' }, { directory: REPO, sessionId: null });
    await wait(50);
    expect(ran).toEqual(['capture-tab:browser.capture']);
    expect(resultPaths).toEqual(['/api/browser-control/capture-result', '/api/browser-control/result']);
    expect(posted[1]).toEqual({
      requestId: 'req-1',
      ok: false,
      error: 'The server rejected the browser screenshot (HTTP 413). No screenshot was saved.',
    });
  } finally {
    remove();
    resetRequests();
  }
});

describe('opening a page before any view exists', () => {
  beforeEach(resetRequests);

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  test('lets the view that the open created apply the layout that was asked for', async () => {
    const opened: string[] = [];
    const ran: Array<{ action: string; parameters: Record<string, unknown> }> = [];

    cleanups.push(registerBrowserOpener((url) => {
      opened.push(url);
      // The pane mounts a moment after the tab is created, as it does in the app.
      setTimeout(() => {
        cleanups.push(registerBrowserController({
          tabId: 'tab-new',
          directory: REPO,
          ownerSessionId: null,
          describe: () => ({ title: '', url: '' }),
          run: async (action, parameters) => {
            ran.push({ action, parameters });
            return { viewport: { mode: 'mobile', width: 390, height: 844 } };
          },
        }));
      }, 120);
      return 'tab-new';
    }));

    emitOpen({ url: 'https://example.test', viewport: 'mobile' });
    await wait(400);

    expect(opened).toEqual(['https://example.test']);
    expect(ran).toEqual([{ action: 'browser.resize', parameters: { viewport: 'mobile' } }]);
    expect(posted[0]?.data).toEqual({
      url: 'https://example.test',
      opened: true,
      tabId: 'tab-new',
      viewportApplied: true,
      viewport: { mode: 'mobile', width: 390, height: 844 },
      drivable: false,
    });
  });

  test('gives the steps an open runs in the new view the deadline of the request', async () => {
    Object.defineProperty(globalThis, 'window', { value: desktopWindow(), configurable: true, writable: true });
    cleanups.push(() => Reflect.deleteProperty(globalThis, 'window'));
    const steps: Array<{ action: string; expiresAt: number | null }> = [];
    let finish: () => void = () => undefined;
    const settled = new Promise<void>((resolve) => { finish = resolve; });
    cleanups.push(registerBrowserOpener(() => {
      cleanups.push(registerBrowserController({
        tabId: 'tab-new',
        directory: REPO,
        ownerSessionId: null,
        describe: () => ({ title: '', url: '' }),
        run: async (action, _parameters, _sessionId, expiresAt) => {
          steps.push({ action, expiresAt });
          if (action === 'browser.settle') finish();
          return {};
        },
      }));
      return 'tab-new';
    }));

    const before = Date.now();
    emitOpen({ url: 'https://example.test', viewport: 'mobile' }, UNKNOWN_CONTEXT, null, 45_000);
    await settled;
    const after = Date.now();

    expect(steps.map((step) => step.action)).toEqual(['browser.resize', 'browser.settle']);
    for (const { expiresAt } of steps) {
      expect(expiresAt).toBeGreaterThanOrEqual(before + 45_000);
      expect(expiresAt).toBeLessThanOrEqual(after + 45_000);
    }
  });

  test('does nothing at all when another client was granted the request', async () => {
    grantClaims = false;
    const opened: string[] = [];
    const ran: string[] = [];
    cleanups.push(registerBrowserOpener((url) => { opened.push(url); return 'tab-new'; }));
    cleanups.push(tab('tab-1', ran));

    emitOpen({ url: 'https://example.test' });
    await wait(50);

    expect(claims).toEqual(['req-1']);
    // The losing client must not act: a late result cannot undo a click.
    expect(ran).toEqual([]);
    expect(opened).toEqual([]);
    expect(posted).toEqual([]);
  });

  test('does not wait for a view when no layout was requested', async () => {
    cleanups.push(registerBrowserOpener(() => 'tab-new'));

    emitOpen({ url: 'https://example.test' });
    await wait(20);

    expect(posted[0]?.data).toEqual({ url: 'https://example.test', opened: true, tabId: 'tab-new', drivable: false });
  });

  test('on a driving host, an open whose view never appears is drivable and not settled', async () => {
    // Only an Electron renderer can drive the page it shows.
    Object.defineProperty(globalThis, 'window', { value: desktopWindow(), configurable: true, writable: true });
    cleanups.push(() => Reflect.deleteProperty(globalThis, 'window'));
    cleanups.push(registerBrowserOpener(() => 'tab-new'));

    emitOpen({ url: 'https://example.test' });
    // Past the client's own attach deadline.
    await wait(2_400);

    expect(posted[0]?.data).toEqual({ url: 'https://example.test', opened: true, tabId: 'tab-new', settled: false, drivable: true });
  });

  test('on a driving host, an open waits for the new view to say how its page came out', async () => {
    Object.defineProperty(globalThis, 'window', { value: desktopWindow(), configurable: true, writable: true });
    cleanups.push(() => Reflect.deleteProperty(globalThis, 'window'));
    const ran: string[] = [];
    cleanups.push(registerBrowserOpener(() => {
      setTimeout(() => {
        cleanups.push(registerBrowserController({
          tabId: 'tab-new',
          directory: REPO,
          ownerSessionId: null,
          describe: () => ({ title: '', url: '' }),
          run: async (action) => { ran.push(action); return { title: 'App', settled: true }; },
        }));
      }, 120);
      return 'tab-new';
    }));

    emitOpen({ url: 'https://example.test' });
    await wait(400);

    expect(ran).toEqual(['browser.settle']);
    expect(posted[0]?.data).toEqual({
      url: 'https://example.test', opened: true, tabId: 'tab-new', title: 'App', settled: true, drivable: true,
    });
  });

  test('a failed wait on a new tab still reports the open, as not settled', async () => {
    Object.defineProperty(globalThis, 'window', { value: desktopWindow(), configurable: true, writable: true });
    cleanups.push(() => Reflect.deleteProperty(globalThis, 'window'));
    cleanups.push(registerBrowserController({
      tabId: 'tab-new',
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: '', url: '' }),
      run: async () => { throw new Error('The browser panel is not ready'); },
    }));
    cleanups.push(registerBrowserOpener(() => 'tab-new'));

    emitOpen({ url: 'https://example.test' });
    await wait(50);

    expect(posted[0]?.ok).toBe(true);
    expect(posted[0]?.data).toEqual({ url: 'https://example.test', opened: true, tabId: 'tab-new', settled: false, drivable: true });
  });

  test('says the layout was not applied when no view ever appears', async () => {
    cleanups.push(registerBrowserOpener(() => 'tab-new'));

    emitOpen({ url: 'https://example.test', viewport: 'mobile' });
    // Past the client's own attach deadline.
    await wait(2_400);

    // browser.resize cannot run on a host that only displays pages, so the note must not ask for it.
    expect(posted[0]?.data).toEqual({
      url: 'https://example.test',
      opened: true,
      tabId: 'tab-new',
      viewportApplied: false,
      note: 'This client can display a page but cannot drive one, so the viewport was not applied. '
        + 'browser.resize is not available here.',
      drivable: false,
    });
  });

  test('tells a desktop host with no view yet to apply the layout with browser.resize', async () => {
    Object.defineProperty(globalThis, 'window', { value: desktopWindow(), configurable: true, writable: true });
    cleanups.push(() => Reflect.deleteProperty(globalThis, 'window'));
    cleanups.push(registerBrowserOpener(() => 'tab-new'));

    emitOpen({ url: 'https://example.test', viewport: 'mobile' });
    // Past the client's own attach deadline.
    await wait(2_400);

    expect(posted[0]?.data).toEqual({
      url: 'https://example.test',
      opened: true,
      tabId: 'tab-new',
      viewportApplied: false,
      note: 'The panel had no browser view yet, so the viewport was not applied. Call browser.resize now that one exists.',
      drivable: true,
    });
  });
});

describe('choosing the tab an action runs in', () => {
  beforeEach(resetRequests);

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  test('runs in the tab the user sees, not the one that registered last', async () => {
    const ran: string[] = [];
    cleanups.push(tab('shown', ran));
    cleanups.push(tab('background', ran));
    setShownBrowserTab(REPO, 'shown');

    emit('browser.click', { selector: 'button' });
    await wait(50);

    expect(ran).toEqual(['shown:browser.click']);
  });

  test('tells the tab when the server stops waiting for the action, and says nothing when the server names no wait', async () => {
    const deadlines: Array<number | null> = [];
    let finish: () => void = () => undefined;
    const nextRun = () => new Promise<void>((resolve) => { finish = resolve; });
    cleanups.push(registerBrowserController({
      tabId: 'shown',
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: '', url: '' }),
      run: async (_action, _parameters, _sessionId, expiresAt) => { deadlines.push(expiresAt); finish(); return {}; },
    }));
    setShownBrowserTab(REPO, 'shown');

    const before = Date.now();
    const firstRun = nextRun();
    emit('browser.click', { selector: 'button' }, UNKNOWN_CONTEXT, null, 20_000);
    await firstRun;
    const after = Date.now();
    const secondRun = nextRun();
    emit('browser.click', { selector: 'button' });
    await secondRun;

    expect(deadlines).toHaveLength(2);
    expect(deadlines[0]).toBeGreaterThanOrEqual(before + 20_000);
    expect(deadlines[0]).toBeLessThanOrEqual(after + 20_000);
    expect(deadlines[1]).toBeNull();
  });

  test('routes browser.select with its option criterion', async () => {
    const seen: Array<{ action: string; parameters: Record<string, unknown> }> = [];
    cleanups.push(registerBrowserController({
      tabId: 'shown',
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: '', url: '' }),
      run: async (action, parameters) => { seen.push({ action, parameters }); return {}; },
    }));
    setShownBrowserTab(REPO, 'shown');

    emit('browser.select', { selector: '#country', label: 'Canada' });
    await wait(50);

    expect(seen).toEqual([{ action: 'browser.select', parameters: { selector: '#country', label: 'Canada' } }]);
  });

  test('runs in the named tab and passes the rest of the parameters without tabId', async () => {
    const seen: Array<Record<string, unknown>> = [];
    cleanups.push(tab('shown', []));
    cleanups.push(registerBrowserController({
      tabId: 'background',
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: '', url: '' }),
      run: async (_action, parameters) => { seen.push(parameters); return {}; },
    }));
    setShownBrowserTab(REPO, 'shown');

    emit('browser.click', { selector: 'button', tabId: 'background' });
    await wait(50);

    expect(seen).toEqual([{ selector: 'button' }]);
  });

  test('lists every tab in a snapshot, marking the one the user sees', async () => {
    cleanups.push(tab('shown', []));
    cleanups.push(tab('background', []));
    setShownBrowserTab(REPO, 'shown');

    emit('browser.snapshot', {});
    await wait(50);

    expect(posted[0]?.data).toEqual({
      url: 'https://shown.test/',
      tabs: [
        { id: 'shown', title: 'Title shown', url: 'https://shown.test/', owner: 'user', active: true },
        { id: 'background', title: 'Title background', url: 'https://background.test/', owner: 'user', active: false },
      ],
    });
  });

  test('a paired session cannot operate a user tab or a matching session on another machine', async () => {
    const directory = '/nodes/aaaaaaaaaaaa/repo';
    const ran: string[] = [];
    cleanups.push(tab('mine', ran, { directory, ownerSessionId: 'session' }));
    cleanups.push(tab('user', ran, { directory }));
    cleanups.push(tab('elsewhere', ran, { directory: '/nodes/bbbbbbbbbbbb/repo', ownerSessionId: 'session' }));
    for (const tabId of ['user', 'elsewhere']) {
      emit('browser.click', { selector: 'button', tabId }, { directory, sessionId: 'session' });
      await wait(50);
      expect(posted.at(-1)?.ok).toBe(false);
    }
    emit('browser.snapshot', {}, { directory, sessionId: 'session' });
    await wait(50);
    expect(ran).toEqual(['mine:browser.snapshot']);
    expect(posted.at(-1)?.data).toMatchObject({ tabs: [{ id: 'mine' }] });
  });

  test('refuses an unknown tab instead of acting on another one', async () => {
    const ran: string[] = [];
    cleanups.push(tab('shown', ran));

    emit('browser.click', { selector: 'button', tabId: 'gone' });
    await wait(600);

    expect(ran).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('no browser tab with id gone');
  });

  test('opens a page in a new background tab instead of replacing the one the user sees', async () => {
    const ran: string[] = [];
    const opened: string[] = [];
    cleanups.push(tab('shown', ran));
    setShownBrowserTab(REPO, 'shown');
    cleanups.push(registerBrowserOpener((url) => { opened.push(url); return 'agent-tab'; }));

    emit('browser.open', { url: 'https://example.test' });
    await wait(50);

    expect(ran).toEqual([]);
    expect(opened).toEqual(['https://example.test']);
    expect(posted[0]?.data).toEqual({ url: 'https://example.test', opened: true, tabId: 'agent-tab', drivable: false });
  });

  test('navigates the named tab when browser.open gives one', async () => {
    const ran: string[] = [];
    const opened: string[] = [];
    cleanups.push(tab('agent-tab', ran));
    cleanups.push(registerBrowserOpener((url) => { opened.push(url); return 'other'; }));

    emit('browser.open', { url: 'https://example.test', tabId: 'agent-tab' });
    await wait(50);

    expect(opened).toEqual([]);
    expect(ran).toEqual(['agent-tab:browser.open']);
  });
});

/**
 * Regression coverage for https://github.com/openchamber/openchamber/issues/3313:
 * two sessions sharing one browser panel must not read or drive each other's
 * pages, and a page opened by a session in another project lands in that
 * project.
 */
describe('tabs belong to the session that opened them', () => {
  beforeEach(resetRequests);

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  const sessionA: RequestContext = { directory: '/repo-a', sessionId: 'ses_a' };
  const sessionB: RequestContext = { directory: '/repo-b', sessionId: 'ses_b' };

  test('opens the tab with the calling session and its project', async () => {
    const contexts: RequestContext[] = [];
    cleanups.push(registerBrowserOpener((_url, context) => { contexts.push(context); return 'tab-a'; }));

    emitOpen({ url: 'https://a.test' }, sessionA);
    await wait(20);

    expect(contexts).toEqual([sessionA]);
  });

  test("an action without tabId runs in the session's own tab, not the one on screen", async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    cleanups.push(tab('tab-b', ran, { directory: '/repo-b', ownerSessionId: 'ses_b' }));
    setShownBrowserTab('/repo-b', 'tab-b');

    emit('browser.snapshot', {}, sessionA);
    await wait(50);

    expect(ran).toEqual(['tab-a:browser.snapshot']);
  });

  test('returns to the tab the session opened last', async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a1', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    cleanups.push(registerBrowserOpener(() => 'tab-a2'));
    emitOpen({ url: 'https://a2.test' }, sessionA);
    await wait(20);
    cleanups.push(tab('tab-a2', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    // A tab of the same session that registers later, as a restored one does
    // when it wakes, does not take over.
    cleanups.push(tab('tab-a3', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    posted.length = 0;

    emit('browser.click', { selector: 'button' }, sessionA);
    await wait(50);

    expect(ran).toEqual(['tab-a2:browser.click']);
  });

  test("never drives another session's tab, and says why", async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { directory: '/repo-b', ownerSessionId: 'ses_a' }));
    setShownBrowserTab('/repo-b', 'tab-a');

    emit('browser.click', { selector: 'button' }, sessionB);
    await wait(600);

    expect(ran).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('no browser tab of its own');
    // Another session's tab in the caller's project is listed, so the agent
    // can still use it when the user asks for it by name.
    expect(posted[0]?.error).toContain('tab-a');
  });

  test("uses the user's tab on screen when the session has none of its own", async () => {
    const ran: string[] = [];
    cleanups.push(tab('mine', ran, { directory: '/repo-b' }));
    setShownBrowserTab('/repo-b', 'mine');

    emit('browser.snapshot', {}, sessionB);
    // Past the head start a client holding the session's own tab gets.
    await wait(600);

    expect(ran).toEqual(['mine:browser.snapshot']);
    expect(posted[0]?.data).toEqual({
      url: 'https://mine.test/',
      tabs: [{ id: 'mine', title: 'Title mine', url: 'https://mine.test/', owner: 'user', active: true }],
    });
  });

  test("leaves the user's tab alone when it is in another project", async () => {
    const ran: string[] = [];
    cleanups.push(tab('mine', ran, { directory: '/repo-b' }));
    setShownBrowserTab('/repo-b', 'mine');

    emit('browser.click', { selector: 'button' }, sessionA);
    await wait(600);

    expect(ran).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    // Not offered as a target either.
    expect(posted[0]?.error).not.toContain('mine');
  });

  test("lets a client holding the session's own tab claim before falling back to the user's tab", async () => {
    const ran: string[] = [];
    cleanups.push(tab('mine', ran, { directory: '/repo-a' }));
    setShownBrowserTab('/repo-a', 'mine');

    emit('browser.click', { selector: 'button' }, sessionA);
    await wait(100);
    expect(claims).toEqual([]);

    await wait(500);
    expect(claims).toEqual(['req-1']);
    expect(ran).toEqual(['mine:browser.click']);
  });

  test("a request with no session stays out of another project's agent tab", async () => {
    const ran: string[] = [];
    cleanups.push(tab('elsewhere', ran, { directory: '/repo-c', ownerSessionId: 'ses_c' }));

    emit('browser.click', { selector: 'button' });
    await wait(50);

    expect(ran).toEqual([]);
    expect(claims).toEqual([]);
  });

  test('a named tab runs wherever it belongs, and the listing says who opened each', async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    cleanups.push(tab('tab-b', ran, { directory: '/repo-a', ownerSessionId: 'ses_b' }));
    cleanups.push(tab('elsewhere', ran, { directory: '/repo-c', ownerSessionId: 'ses_c' }));

    emit('browser.snapshot', { tabId: 'tab-b' }, sessionA);
    await wait(50);

    expect(ran).toEqual(['tab-b:browser.snapshot']);
    expect(posted[0]?.data).toEqual({
      url: 'https://tab-b.test/',
      tabs: [
        { id: 'tab-a', title: 'Title tab-a', url: 'https://tab-a.test/', owner: 'you', active: true },
        { id: 'tab-b', title: 'Title tab-b', url: 'https://tab-b.test/', owner: 'another session', active: false },
      ],
    });
  });
});

describe('tabs that have not loaded their page yet', () => {
  beforeEach(resetRequests);

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  /** A sleeping tab whose view mounts a moment after it is woken, as in the app. */
  const sleepingTab = (tabId: string, ran: string[], woken: string[]) => {
    let release = () => {};
    release = registerSleepingBrowserTab({
      tabId,
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: '', url: `https://${tabId}.test/` }),
      wake: () => {
        woken.push(tabId);
        setTimeout(() => {
          release();
          cleanups.push(tab(tabId, ran));
        }, 80);
      },
    });
    return () => release();
  };

  test('lists sleeping tabs without waking them', async () => {
    const woken: string[] = [];
    cleanups.push(registerBrowserController({
      tabId: 'loaded',
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: 'Loaded', url: 'https://loaded.test/' }),
      run: async () => ({ url: 'https://loaded.test/' }),
    }));
    cleanups.push(sleepingTab('asleep', [], woken));
    setShownBrowserTab(REPO, 'loaded');

    emit('browser.snapshot', {});
    await wait(50);

    expect(woken).toEqual([]);
    expect(posted[0]?.data).toEqual({
      url: 'https://loaded.test/',
      tabs: [
        { id: 'loaded', title: 'Loaded', url: 'https://loaded.test/', owner: 'user', active: true },
        { id: 'asleep', title: '', url: 'https://asleep.test/', owner: 'user', active: false },
      ],
    });
  });

  test('wakes a named sleeping tab only after the claim, then runs there', async () => {
    const ran: string[] = [];
    const woken: string[] = [];
    cleanups.push(sleepingTab('asleep', ran, woken));

    grantClaims = false;
    emit('browser.click', { selector: 'button', tabId: 'asleep' });
    await wait(200);
    expect(woken).toEqual([]);

    grantClaims = true;
    emit('browser.click', { selector: 'button', tabId: 'asleep' });
    await wait(300);
    expect(woken).toEqual(['asleep']);
    expect(ran).toEqual(['asleep:browser.click']);
    expect(posted[0]?.ok).toBe(true);
  });

  test('wakes the shown tab when an action names none', async () => {
    const ran: string[] = [];
    const woken: string[] = [];
    cleanups.push(sleepingTab('shown-asleep', ran, woken));
    setShownBrowserTab(REPO, 'shown-asleep');

    emit('browser.snapshot', {});
    await wait(300);

    expect(woken).toEqual(['shown-asleep']);
    expect(ran).toEqual(['shown-asleep:browser.snapshot']);
  });

  test('says so when a woken tab never gets a view', async () => {
    cleanups.push(registerSleepingBrowserTab({
      tabId: 'stuck',
      directory: REPO,
      ownerSessionId: null,
      describe: () => ({ title: '', url: '' }),
      wake: () => {},
    }));

    emit('browser.click', { selector: 'button', tabId: 'stuck' });
    await wait(2_400);

    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('could not be loaded');
  });
});

/**
 * Closing is panel state, and only a tab the calling session opened may be
 * closed. The user's own tab and another session's tab are refused, however
 * they are reached.
 */
describe('closing a tab the session opened', () => {
  beforeEach(resetRequests);

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  const sessionA: RequestContext = { directory: '/repo-a', sessionId: 'ses_a' };

  /** A panel closer that records what it was asked to remove. */
  const closer = () => {
    const closed: Array<{ directory: string; tabId: string }> = [];
    const cleanup = registerBrowserCloser((directory, tabId) => {
      closed.push({ directory, tabId });
      return true;
    });
    return { closed, cleanup };
  };

  test('closes the session\'s own tab, not the one the user sees', async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    cleanups.push(tab('mine', ran, { directory: '/repo-a' }));
    setShownBrowserTab('/repo-a', 'mine');
    const { closed, cleanup } = closer();
    cleanups.push(cleanup);

    emit('browser.close', {}, sessionA);
    await wait(50);

    expect(closed).toEqual([{ directory: '/repo-a', tabId: 'tab-a' }]);
    expect(posted[0]).toEqual({ requestId: 'req-1', ok: true, data: { closed: true, tabId: 'tab-a' } });
  });

  test('closes a named tab the session opened', async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    cleanups.push(tab('tab-a2', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));
    const { closed, cleanup } = closer();
    cleanups.push(cleanup);

    emit('browser.close', { tabId: 'tab-a' }, sessionA);
    await wait(50);

    expect(closed).toEqual([{ directory: '/repo-a', tabId: 'tab-a' }]);
    expect(posted[0]?.data).toEqual({ closed: true, tabId: 'tab-a' });
  });

  test("never closes the user's tab, even when it is the one on screen", async () => {
    const ran: string[] = [];
    cleanups.push(tab('mine', ran, { directory: '/repo-a' }));
    setShownBrowserTab('/repo-a', 'mine');
    const { closed, cleanup } = closer();
    cleanups.push(cleanup);

    emit('browser.close', {}, sessionA);
    // Past the head start a client holding the session's own tab gets.
    await wait(600);

    expect(closed).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('never close a tab the user opened');
  });

  test('refuses to close a tab another session opened, named by tabId', async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-b', ran, { directory: '/repo-a', ownerSessionId: 'ses_b' }));
    const { closed, cleanup } = closer();
    cleanups.push(cleanup);

    emit('browser.close', { tabId: 'tab-b' }, sessionA);
    await wait(50);

    expect(closed).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('was not opened by this session');
  });

  test('says there is no browser to close a tab in when none is registered', async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { directory: '/repo-a', ownerSessionId: 'ses_a' }));

    emit('browser.close', { tabId: 'tab-a' }, sessionA);
    await wait(50);

    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('no browser here to close a tab in');
  });

  test("refuses a caller with no session, even naming the user's tab", async () => {
    const ran: string[] = [];
    cleanups.push(tab('mine', ran, { directory: REPO }));
    setShownBrowserTab(REPO, 'mine');
    const { closed, cleanup } = closer();
    cleanups.push(cleanup);

    // A user tab has ownerSessionId null; a caller with no session must not
    // match it and close it.
    emit('browser.close', { tabId: 'mine' }, UNKNOWN_CONTEXT);
    await wait(600);

    expect(closed).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('did not come from a session');
  });

  test('answers "no such tab" when the named tab is gone and a closer is registered', async () => {
    const { closed, cleanup } = closer();
    cleanups.push(cleanup);

    emit('browser.close', { tabId: 'gone' }, sessionA);
    await wait(600);

    expect(closed).toEqual([]);
    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('no browser tab with id gone');
  });
});

/**
 * Several windows can be connected to one server, a desktop app on another
 * machine among them. What any of them could serve goes to the window the user
 * acted in last; the request names it.
 */
describe('the window the user is at claims first', () => {
  beforeEach(resetRequests);

  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  const session: RequestContext = { directory: REPO, sessionId: 'ses_a' };

  /** Names this window's event-stream connection, as the server's ready event does. */
  const connectAs = (connectionId: string): void => {
    listener?.({ type: 'event-stream-ready', connectionId });
  };

  test('a window the user is not at gives the preferred one a head start on a new tab', async () => {
    cleanups.push(registerBrowserOpener(() => 'tab-new'));
    connectAs('here');

    emitOpen({ url: 'https://example.test' }, session, 'there');
    await wait(400);
    expect(claims).toEqual([]);

    // The preferred window never claimed, so this one serves the request.
    await wait(1_300);
    expect(claims).toEqual(['req-1']);
  });

  test('the window the user is at claims a new tab at once', async () => {
    cleanups.push(registerBrowserOpener(() => 'tab-new'));
    connectAs('here');

    emitOpen({ url: 'https://example.test' }, session, 'here');
    await wait(20);

    expect(claims).toEqual(['req-1']);
  });

  test("a window the user is not at gives the preferred one a head start on the user's tab", async () => {
    const ran: string[] = [];
    cleanups.push(tab('mine', ran));
    setShownBrowserTab(REPO, 'mine');
    connectAs('here');

    emit('browser.snapshot', {}, session, 'there');
    await wait(600);
    expect(ran).toEqual([]);

    await wait(1_400);
    expect(ran).toEqual(['mine:browser.snapshot']);
  });

  test("an action in the session's own tab runs at once wherever the user is", async () => {
    const ran: string[] = [];
    cleanups.push(tab('tab-a', ran, { ownerSessionId: 'ses_a' }));
    connectAs('here');

    emit('browser.click', { selector: 'button' }, session, 'there');
    await wait(50);

    expect(ran).toEqual(['tab-a:browser.click']);
  });

  test('a window with no tab for the session lets the window the user is at answer first', async () => {
    cleanups.push(registerBrowserOpener(() => null));
    connectAs('here');

    // The preferred window may hold the user's tab; its claim may come over a relay.
    emit('browser.snapshot', {}, session, 'there');
    await wait(600);
    expect(claims).toEqual([]);

    // Nobody else claimed, so this window says why it cannot serve.
    await wait(1_400);
    expect(claims).toEqual(['req-1']);
    expect(posted[0]?.ok).toBe(false);
  });

  test('the window the user is at waits as long before saying it has no tab for the session', async () => {
    cleanups.push(registerBrowserOpener(() => null));
    connectAs('here');

    emit('browser.snapshot', {}, session, 'here');
    await wait(600);
    expect(claims).toEqual([]);

    await wait(1_400);
    expect(claims).toEqual(['req-1']);
    expect(posted[0]?.ok).toBe(false);
  });
});

describe('project-local browser tab ids', () => {
  const caller = { directory: REPO, sessionId: 'session' };
  const page = (directory: string, tabId: string, url: string, visible = false) => registerBrowserController({
    directory, tabId, visible, ownerSessionId: null,
    describe: () => ({ title: 'Example page', url }),
    run: async () => ({ url }),
  });

  beforeEach(resetRequests);
  afterEach(() => {
    while (cleanups.length > 0) cleanups.pop()?.();
  });

  test('a second project registering its first tab does not replace the visible one', async () => {
    cleanups.push(page(REPO, 'browser', 'https://first.example/', true));
    cleanups.push(page('/other', 'browser', 'https://second.example/'));
    setShownBrowserTab(REPO, 'browser');
    emit('browser.snapshot', {}, caller);
    await wait(600);

    expect(posted[0]?.data).toEqual({
      url: 'https://first.example/',
      tabs: [{ id: 'browser', title: 'Example page', url: 'https://first.example/', owner: 'user', active: true }],
    });
  });

  test('a named sleeping tab wakes in the caller’s project even when the same id is mounted elsewhere', async () => {
    cleanups.push(registerSleepingBrowserTab({
      directory: REPO, tabId: 'browser', ownerSessionId: null,
      describe: () => ({ title: '', url: 'https://sleeping.example/' }),
      wake: () => { cleanups.push(page(REPO, 'browser', 'https://awake.example/')); },
    }));
    cleanups.push(page('/other', 'browser', 'https://other.example/', true));
    setShownBrowserTab('/other', 'browser');
    emit('browser.snapshot', { tabId: 'browser' }, caller);
    await wait(100);

    expect(posted[0]?.data).toMatchObject({ url: 'https://awake.example/' });
  });

  test('a snapshot follows the visible pane when the shown-tab marker is stale', async () => {
    cleanups.push(page(REPO, 'old', 'https://old.example/'));
    cleanups.push(page(REPO, 'new', 'https://new.example/', true));
    setShownBrowserTab(REPO, 'old');
    emit('browser.snapshot', {}, caller);
    await wait(600);

    expect(posted[0]?.data).toMatchObject({ url: 'https://new.example/' });
  });

  test('a tab that mounts while the snapshot is waiting can answer it', async () => {
    cleanups.push(registerBrowserOpener(() => null));
    setShownBrowserTab(REPO, 'loading');
    emit('browser.snapshot', {}, caller);
    await wait(50);
    cleanups.push(page(REPO, 'loading', 'https://ready.example/', true));
    await wait(550);

    expect(posted[0]?.data).toMatchObject({ url: 'https://ready.example/' });
  });

  test('an unresolved snapshot identifies a navigated tab by its current URL', async () => {
    cleanups.push(page(REPO, 'browser:https://old.example/', 'https://current.example/'));
    setShownBrowserTab('/other', 'elsewhere');
    emit('browser.snapshot', {}, caller);
    await wait(600);

    expect(posted[0]?.ok).toBe(false);
    expect(posted[0]?.error).toContain('Example page');
    expect(posted[0]?.error).toContain('https://current.example/');
  });
});
