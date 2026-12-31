import React, { act } from 'react';
import { afterEach, beforeEach, expect, setDefaultTimeout, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Root } from 'react-dom/client';
import type { ExternalToast } from 'sonner';
import { startLoopbackServer } from '@/test/loopbackServer.fixture';
import type { ScheduledTask } from '@/lib/scheduledTasksApi';

// The first mount loads the whole page, which takes seconds on a busy machine.
setDefaultTimeout(30_000);

const ALPHA = '/work/alpha';
const BETA = '/work/beta';
const TOKEN = 'run-1.digest';
const REFUSAL = 'The server text for older clients';
const uncertain = (token = TOKEN) => Response.json({ error: REFUSAL, uncertain: { token } }, { status: 409 });
const started = () => Response.json({ sessionId: 'ses_new', directory: ALPHA });
const task = (id: string, name: string): ScheduledTask => ({
  id, name, enabled: true, targetSessionId: 'ses_target',
  schedule: { kind: 'daily', times: ['09:00'], timezone: 'UTC' },
  execution: { prompt: 'sweep', useDefaults: true },
  state: { createdAt: 1, updatedAt: 1 },
});

let dom: Window;
let root: Root;
let server: Awaited<ReturnType<typeof startLoopbackServer>>;
let fetchSpy: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
let mount: (view: React.ReactNode) => Promise<void>;
let view: typeof import('./ScheduledTasksDialog');
let projects: typeof import('@/stores/useProjectsStore');
let projectsBefore: ReturnType<typeof import('@/stores/useProjectsStore').useProjectsStore.getState>;
let toastSpies: Array<ReturnType<typeof spyOn>>;
const globals = new Map<string, PropertyDescriptor | undefined>();
/** Bodies of the run requests the server received, in order. */
const runs: string[] = [];
let listReads = 0;
let left: string[] = [];
const toasts: string[] = [];
let toastAction: ExternalToast['action'];
let answers: Array<() => Response | null | Promise<Response>> = [];

beforeEach(async () => {
  runs.length = 0;
  toasts.length = 0;
  toastAction = undefined;
  left = [];
  listReads = 0;
  answers = [];
  dom = new Window({ url: 'http://localhost' });
  const values = {
    window: dom, document: dom.document, navigator: dom.navigator, localStorage: dom.localStorage,
    Node: dom.Node, Element: dom.Element, HTMLElement: dom.HTMLElement,
    HTMLInputElement: dom.HTMLInputElement, HTMLTextAreaElement: dom.HTMLTextAreaElement, HTMLButtonElement: dom.HTMLButtonElement,
    Event: dom.Event, CustomEvent: dom.CustomEvent, MouseEvent: dom.MouseEvent, PointerEvent: dom.PointerEvent, KeyboardEvent: dom.KeyboardEvent, FocusEvent: dom.FocusEvent,
    DOMRect: dom.DOMRect, getComputedStyle: dom.getComputedStyle.bind(dom), ResizeObserver: dom.ResizeObserver, MutationObserver: dom.MutationObserver,
    matchMedia: dom.matchMedia.bind(dom),
    requestAnimationFrame: dom.requestAnimationFrame.bind(dom), cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const [name, value] of Object.entries(values)) {
    globals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
    Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
  }
  server = await startLoopbackServer(async ({ method, path, body }) => {
    if (method === 'POST' && path === '/api/projects/alpha/scheduled-tasks/task-1/run') {
      runs.push(body);
      const answer = answers.shift();
      return answer ? answer() : new Response('unexpected run', { status: 500 });
    }
    if (path === '/api/projects/alpha/scheduled-tasks') {
      listReads += 1;
      return Response.json({ tasks: [task('task-1', 'Sweep')] });
    }
    if (path === '/api/projects/beta/scheduled-tasks') return Response.json({ tasks: [] });
    return new Response(null, { status: 503 });
  });
  fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(server.fetch);
  const { createRoot } = await import('react-dom/client');
  view = await import('./ScheduledTasksDialog');
  projects = await import('@/stores/useProjectsStore');
  const { I18nProvider } = await import('@/lib/i18n');
  const { SyncProvider } = await import('@/sync/sync-context');
  const { RuntimeAPIProvider } = await import('@/contexts/RuntimeAPIProvider');
  const { ThemeSystemProvider } = await import('@/contexts/ThemeSystemContext');
  const apis = (await import('../../../browser/src/api')).createWebAPIs();
  const { toast } = await import('@/components/ui');
  toastSpies = (['success', 'info', 'warning', 'error'] as const).map((kind) => (
    spyOn(toast, kind).mockImplementation((message, data) => { toasts.push(`${kind}: ${String(message)}`); toastAction = data?.action; return kind; })
  ));
  projectsBefore = projects.useProjectsStore.getState();
  projects.useProjectsStore.setState({ projects: [{ id: 'alpha', path: ALPHA }, { id: 'beta', path: BETA }], activeProjectId: 'alpha' });
  const sdk = OpenCode.make({ baseUrl: 'http://run.test', fetch: () => new Promise<Response>(() => undefined) });
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  mount = (node) => act(async () => root.render(
    <RuntimeAPIProvider apis={apis}>
      <ThemeSystemProvider>
        <I18nProvider>
          <SyncProvider sdk={sdk} directory={ALPHA}>{node}</SyncProvider>
        </I18nProvider>
      </ThemeSystemProvider>
    </RuntimeAPIProvider>,
  ));
  await mount(<view.ScheduledTasksView layout="page" onLeave={(reason) => { left.push(reason); }} />);
  await until(() => button('Run now') !== undefined);
  listReads = 0;
});

afterEach(async () => {
  await act(async () => root.unmount());
  await settle();
  for (const spy of toastSpies) spy.mockRestore();
  fetchSpy.mockRestore();
  await server.stop();
  projects.useProjectsStore.setState(projectsBefore, true);
  await dom.happyDOM.abort();
  for (const [name, descriptor] of globals) {
    if (descriptor) Object.defineProperty(globalThis, name, descriptor);
    else Reflect.deleteProperty(globalThis, name);
  }
  globals.clear();
  dom.close();
});

const sleep = (ms: number) => new Promise<void>((done) => { setTimeout(done, ms); });
const settle = () => act(async () => { await sleep(60); });
const until = async (done: () => boolean) => {
  const deadline = Date.now() + 10_000;
  while (!done()) {
    if (Date.now() > deadline) throw new Error(`timed out: ${done} | toasts ${toasts.join(', ')} | ${document.body.textContent}`);
    await act(async () => { await sleep(5); });
  }
};
const button = (label: string) => [...document.querySelectorAll<HTMLButtonElement>('button')].find((node) => node.textContent?.trim() === label);
const dialog = () => document.querySelector('[role="dialog"]');
const press = (label: string) => act(async () => {
  const node = button(label);
  if (!node) throw new Error(`no button ${label}`);
  node.click();
});
const openToastSession = async () => {
  const action = toastAction;
  if (!action || typeof action !== 'object' || !('onClick' in action)) throw new Error('the message has no button');
  expect(action.label).toBe('Open session');
  const { createRoot } = await import('react-dom/client');
  const host = document.createElement('div');
  const message = createRoot(host);
  try {
    await act(async () => message.render(<button onClick={action.onClick}>{action.label}</button>));
    const open = host.querySelector('button');
    if (!open) throw new Error('missing toast action');
    await act(async () => open.click());
  } finally {
    await act(async () => message.unmount());
  }
};
const runNow = async (...replies: typeof answers) => {
  answers = replies;
  await press('Run now');
};
const askToSendAgain = async (...later: typeof answers) => {
  await runNow(() => uncertain(), ...later);
  await until(() => dialog() !== null);
};
const idle = () => button('Run now')?.disabled === false;
const CONFIRMED = JSON.stringify({ confirmUncertain: TOKEN });

test('an ordinary run asks nothing and sends one request without a body', async () => {
  await runNow(started);
  await until(() => left.length > 0);
  expect(runs).toEqual(['']);
  expect(dialog()).toBeNull();
  expect(toasts).toEqual(['success: Task started']);
});

test('an unknown delivery warns about a duplicate, holds the task and sends nothing by itself', async () => {
  await askToSendAgain();
  const text = dialog()?.textContent ?? '';
  expect(text).toContain('"Sweep"');
  expect(text).toContain('may already have arrived');
  expect(text).toContain('may create a duplicate');
  expect(document.body.textContent).not.toContain(REFUSAL);
  expect(document.activeElement?.textContent).toBe('Cancel');
  expect(button('Run now')?.disabled).toBe(true);
  await settle();
  expect(runs).toEqual(['']);
  expect(toasts).toEqual([]);
});

for (const [way, leave] of [
  ['Cancel', () => press('Cancel')],
  ['Escape', () => act(async () => { document.activeElement?.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true })); })],
] as const) {
  test(`${way} sends nothing and says nothing, and the next click asks again`, async () => {
    await askToSendAgain();
    await leave();
    await until(() => dialog() === null && idle());
    await settle();
    expect(runs).toEqual(['']);
    expect(toasts).toEqual([]);
    await askToSendAgain();
    expect(runs).toEqual(['', '']);
  });
}

test('Send again sends the token once, even on a double click, and ends like an ordinary run', async () => {
  await askToSendAgain(started);
  const again = button('Send again');
  await act(async () => { again?.click(); again?.click(); });
  await until(() => left.length > 0);
  await settle();
  expect(runs).toEqual(['', CONFIRMED]);
  expect(toasts).toEqual(['success: Task started']);
});

test('a task that changed while the dialog was open is not sent and not asked about twice', async () => {
  await askToSendAgain(() => uncertain('run-1.edited'));
  await press('Send again');
  await until(() => toasts.length > 0 && idle());
  await settle();
  expect(runs).toEqual(['', CONFIRMED]);
  expect(dialog()).toBeNull();
  expect(toasts).toEqual(['info: The task or its last run has changed, so nothing was sent. Check the task and run it again.']);
  expect(listReads).toBe(1);
  expect(left).toEqual([]);
});

test('a confirmation that is already settled says so and reloads the list', async () => {
  await askToSendAgain(() => Response.json({ error: REFUSAL, settled: true }, { status: 409 }));
  await press('Send again');
  await until(() => toasts.length > 0 && idle());
  expect(runs).toEqual(['', CONFIRMED]);
  expect(toasts).toEqual(['info: The earlier message has arrived or was already sent again. Nothing was sent now.']);
  expect(listReads).toBe(1);
});

for (const [taskChanged, shown] of [
  [false, 'info: The message from the last run is still waiting in its session, so nothing was sent. It will start with the next message there. To run the task again, delete the waiting message first.'],
  [true, 'info: The message from the last run is still waiting in its session, and the task has changed since then. Nothing was sent. The old message will start with the next message there. To run the changed task, delete the waiting message first.'],
] as const) {
  test(`a message that still waits in its session is explained and never sent again (task changed: ${taskChanged})`, async () => {
    await runNow(() => Response.json({ error: REFUSAL, waiting: { sessionId: 'ses_waiting', taskChanged } }, { status: 409 }));
    await until(() => toasts.length > 0 && idle());
    await settle();
    expect(toasts).toEqual([shown]);
    expect(dialog()).toBeNull();
    expect(runs).toEqual(['']);
    expect(left).toEqual([]);
    await openToastSession();
    expect(left).toEqual(['session']);
    expect(runs).toEqual(['']);
  });
}

const QUEUED = 'info: Nothing has been sent yet. Other messages are still waiting in the task\'s session, so the run is queued. It will be sent once they start with the next message there or are deleted.';

test('a confirmed repeat that other messages hold back is not called a start', async () => {
  await askToSendAgain(() => Response.json({ sessionId: 'ses_target', directory: ALPHA, waitsForInbox: true }));
  await press('Send again');
  await until(() => left.length > 0);
  await settle();
  expect(runs).toEqual(['', CONFIRMED]);
  expect(toasts).toEqual([QUEUED]);
  expect(left).toEqual(['session']);
});

test('a later click on that run gives the same reason and a way to its session', async () => {
  await runNow(() => Response.json({ error: 'task is already queued', busy: 'queued', waitsForInbox: true }, { status: 409 }));
  await until(() => toasts.length > 0 && idle());
  expect(toasts).toEqual([QUEUED]);
  expect(dialog()).toBeNull();
  expect(left).toEqual([]);
  await openToastSession();
  expect(left).toEqual(['session']);
  expect(runs).toEqual(['']);
});

test('other refusals never offer to send again', async () => {
  for (const [body, status, shown] of [
    [{ error: 'Project changed' }, 409, 'error: Project changed'],
    [{ error: 'Busy', busy: 'queued' }, 409, 'info: This task is already waiting in the queue and will run when a slot frees up'],
    [{ error: 'Odd', uncertain: { token: '' } }, 409, 'error: Odd'],
    [{ error: 'Odd', waiting: { sessionId: '' } }, 409, 'error: Odd'],
    [{ error: 'OpenCode is unavailable. Nothing was sent.' }, 503, 'error: OpenCode is unavailable. Nothing was sent.'],
  ] as const) {
    runs.length = 0;
    toasts.length = 0;
    await runNow(() => Response.json(body, { status }));
    await until(() => toasts.length > 0 && idle());
    expect(toasts).toEqual([shown]);
    expect(dialog()).toBeNull();
    expect(runs).toEqual(['']);
  }
});

test('a lost connection after Send again is reported and not repeated', async () => {
  await askToSendAgain(() => null);
  await press('Send again');
  await until(() => toasts.length > 0 && idle());
  await settle();
  expect(runs).toEqual(['', CONFIRMED]);
  expect(toasts).toHaveLength(1);
  expect(toasts[0].startsWith('error: ')).toBe(true);
});

test('moving to another project closes the question without sending', async () => {
  await askToSendAgain();
  await act(async () => { projects.useProjectsStore.setState({ activeProjectId: 'beta' }); });
  await until(() => dialog() === null);
  await settle();
  expect(runs).toEqual(['']);
  expect(toasts).toEqual([]);
});

test('an unknown delivery that arrives after the user left the project asks nothing', async () => {
  let release: (response: Response) => void = () => undefined;
  await runNow(() => new Promise<Response>((done) => { release = done; }));
  await until(() => runs.length === 1);
  await act(async () => { projects.useProjectsStore.setState({ activeProjectId: 'beta' }); });
  release(uncertain());
  await settle();
  expect(dialog()).toBeNull();
  expect(runs).toEqual(['']);
  expect(toasts).toEqual([]);
});

test('closing the page with the question open sends nothing', async () => {
  await askToSendAgain();
  await mount(null);
  await settle();
  expect(dialog()).toBeNull();
  expect(runs).toEqual(['']);
  expect(toasts).toEqual([]);
});

test('switching the machine with the question open sends nothing to the other one', async () => {
  const { switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
  await askToSendAgain();
  await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: 'http://other.test', runtimeKey: 'other-machine' }); });
  try {
    if (button('Send again')) await press('Send again');
    await settle();
    expect(runs).toEqual(['']);
  } finally {
    await act(async () => { switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'url:default' }); });
  }
});
