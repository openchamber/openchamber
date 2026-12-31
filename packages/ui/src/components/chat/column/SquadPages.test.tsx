import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import { queueSchema, taskSchema, type SquadDetail, type SquadRow } from '@/hooks/usePoolDetails';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { I18nProvider } from '@/lib/i18n';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { SyncProvider } from '@/sync/sync-context';
import { createWebAPIs } from '../../../../browser/src/api/index';

plugin({ name: 'squad-pages-worker-url', setup(build) {
  build.onLoad({ filter: /markdown-shiki\.worker\.ts\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });
const { LeadPool } = await import('./LeadPool');
const { SquadTask } = await import('./SquadTask');
const { loadMarkdownRendererModule } = await import('../markdownRendererLoader');
const { openLeadLink } = await import('./openLeadSession');
await loadMarkdownRendererModule();

const sdk = OpenCode.make({ baseUrl: 'http://squad.test', fetch: () => new Promise<Response>(() => undefined) });
const apis = createWebAPIs();

let win: Window;
let root: Root;
let host: HTMLElement;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement, Event: win.Event, MouseEvent: win.MouseEvent,
    getComputedStyle: win.getComputedStyle.bind(win), requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win), ResizeObserver: win.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  await act(async () => root.unmount());
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const render = (node: React.ReactNode) => act(async () => root.render(<SyncProvider sdk={sdk} directory="/repo"><RuntimeAPIContext.Provider value={apis}>
  <I18nProvider><TooltipProvider>{node}</TooltipProvider></I18nProvider>
</RuntimeAPIContext.Provider></SyncProvider>));
const unfold = async (text: string) => {
  const button = Array.from(host.querySelectorAll('button')).find((item) => item.textContent?.includes(text));
  if (!button) throw new Error(`No ${text}`);
  await act(async () => button.click());
};
const base = { sessionId: 'ses', poolId: 'pool', revision: 1 };
const tasksOf = (...tasks: Partial<SquadRow>[]) => queueSchema.parse({ ...base, tasks: tasks.map((task) => ({ role: 'execute', waiting: [], ...task })) });
const nothing = () => {};

test('names the other squad on both sides of a coordinator exchange', async () => {
  const peer = { title: 'Library', squadId: 'squad_peer' };
  const request = spyOn(globalThis, 'fetch').mockImplementation(async input => Response.json(String(input).includes('openchamber/control') ? { ...base, messages: [
    { id: 1, at: 1, from: 'coordinator', to: { agent: peer.squadId }, recipients: [peer.squadId], text: 'Need function', peer: { ...peer, incoming: false } },
    { id: 2, at: 2, from: peer.squadId, to: { task: 'coordinator' }, recipients: ['coordinator'], text: 'Implemented', peer: { ...peer, incoming: true } },
    { id: 3, at: 3, from: 'coordinator', to: { agent: 'lead' }, recipients: ['lead'], text: 'Need build', peer: { ...peer, incoming: false } },
  ] } : {}));
  try {
    await render(<LeadPool sessionId="ses" directory="/repo" status={state => state} open={nothing} navigate={nothing} replace={nothing}
      pools={[{ poolId: 'pool', revision: 1, goal: 'Consumer', state: 'running', total: 1, done: 0, running: 1, blocked: 0 }]}
      page={{ squads: true, entry: { poolId: 'pool', view: 'messages' } }} queue={{ data: tasksOf(), failed: false, reload: nothing }} />);
    expect(/Library.*Need function.*Library.*Implemented/s.test(host.textContent ?? '')).toBe(true);
    expect(host.textContent).not.toContain(peer.squadId);
    expect(host.querySelectorAll('article')[2]?.querySelector('header')?.textContent).toContain('Lead');
  } finally {
    request.mockRestore();
  }
});

test('shows the squad conclusion and handoff before the task list', async () => {
  const data = queueSchema.parse({ ...tasksOf({ key: 'build', state: 'done', title: 'Package' }),
    result: { conclusion: 'partly', summary: 'Linux works', evidence: ['topic at abc123'], remaining: 'Windows untested', decision: 'Choose runner' } });
  await render(<LeadPool sessionId="ses" directory="/repo" status={state => state} open={nothing} navigate={nothing} replace={nothing}
    pools={[{ poolId: 'pool', revision: 1, goal: 'Audit', state: 'done', total: 1, done: 1, running: 0, blocked: 0 }]}
    page={{ squads: true, entry: { poolId: 'pool', view: 'tasks' } }} queue={{ data, failed: false, reload: nothing }} />);
  expect(/Goal partly met.*Linux works.*topic at abc123.*Windows untested.*Choose runner.*Package/s.test(host.textContent ?? '')).toBe(true);
});

const showList = (...tasks: Partial<SquadRow>[]) => render(<LeadPool sessionId="ses" directory="/repo" status={(state) => state} open={nothing} navigate={nothing} replace={nothing}
  pools={[{ poolId: 'pool', revision: 1, goal: 'Audit', state: 'running', total: 2, done: 1, running: 1, blocked: 0 }]}
  page={{ squads: true, entry: { poolId: 'pool', view: 'tasks' } }} queue={{ data: tasksOf(...tasks), failed: false, reload: nothing }} />);

test('the squad tabs keep readable titles and use a neutral label for old servers', async () => {
  const data = tasksOf(
    { key: 'a', title: 'Transfer project files', state: 'running', startedAt: Date.now() - 10000 },
    { key: 'b', title: 'Verify project history', state: 'queued', dependencies: ['a'], waiting: ['a'] },
    { key: 'c', state: 'running', startedAt: Date.now() - 5000 },
  );
  for (const view of ['tasks', 'graph', 'time'] as const) {
    await render(<LeadPool sessionId="ses" directory="/repo" status={state => state} open={nothing} navigate={nothing} replace={nothing}
      pools={[{ poolId: 'pool', revision: 1, goal: 'Transfer projects', state: 'running', total: 3, done: 0, running: 2, blocked: 0 }]}
      page={{ squads: true, entry: { poolId: 'pool', view } }} queue={{ data, failed: false, reload: nothing }} />);
    expect(host.textContent).toContain('Transfer project files');
    if (view !== 'time') expect(host.textContent).toContain('Verify project history');
    expect(/Task \d/.test(host.textContent ?? '')).toBe(false);
    expect(Array.from(host.querySelectorAll('*')).some(node => node.textContent === 'Task')).toBe(true);
  }
});

test('queued rows explain the limit, a decision, a dependency and a busy machine', async () => {
  await showList(...[
    { code: 'agentLimit', count: 4, of: 4 }, { code: 'waits', name: 'Review checks' },
    { code: 'dependsOn', name: 'Build server' }, { code: 'lockHeld', name: 'device · Check login (Mobile)' },
  ].map((cause, i) => ({ key: `queued${i}`, title: `Queued ${i}`, state: 'queued' as const, reasons: [cause] })));
  for (const expected of ['4/4', 'Decision: Review checks', 'Starts after: Build server', 'device · Check login (Mobile)']) {
    expect(host.textContent).toContain(expected);
  }
});

test('folded finished tasks come into view when the last open task finishes', async () => {
  await showList({ key: 'first', state: 'done' }, { key: 'second', state: 'running' });
  expect(host.querySelector('[data-pool-task="first"]')).toBeNull();
  await showList({ key: 'first', state: 'done' }, { key: 'second', state: 'done' });
  expect(host.querySelectorAll('[data-pool-task]')).toHaveLength(2);
});

test('a running task counts from its current attempt and names the check that waits for it', async () => {
  const now = Date.now();
  await showList(
    { key: 'work', state: 'running', startedAt: now - 7_200_000, intervals: [{ attempt: 1, model: 'm', startedAt: now - 7_200_000, finishedAt: now - 7_000_000 }, { attempt: 2, model: 'm', startedAt: now - 300_000 }] },
    { key: 'check', state: 'queued', verifies: 'work' },
  );
  const row = host.querySelector('[data-pool-task="work"]')?.textContent ?? '';
  expect(row).toContain('5m');
  expect(row).not.toContain('2h');
  expect(row).toContain('queued');
});

const showTask = (details: Partial<SquadDetail>) => render(<SquadTask task={tasksOf({ key: 'work', state: 'cancelled' }).tasks[0]} tasks={[]} pools={[]} directory="/repo"
  status={(state) => state} open={nothing} select={nothing}
  details={taskSchema.parse({ ...base, key: 'work', brief: 'Do it', dependsOn: [], resources: [], ...details })} />);
const attempt = (number: number, report: Pick<SquadDetail, 'summary' | 'evidence'>) => ({ attempt: number, model: 'm', startedAt: 1, finishedAt: 2, report });

test('a task stopped after its only report still shows that report', async () => {
  await showTask({ history: [attempt(1, { summary: 'Half is done', evidence: ['Log line'] })] });
  expect(host.textContent).toContain('Half is done');
  await unfold('Evidence');
  expect(host.textContent).toContain('Log line');
});

test('the last attempt keeps evidence the result does not have, even with the same summary', async () => {
  await showTask({ summary: 'Same', evidence: ['Old line'], history: [attempt(1, { summary: 'Same', evidence: ['Old line'] }), attempt(2, { summary: 'Same', evidence: ['New line'] })] });
  await unfold('Attempt 2');
  const last = Array.from(host.querySelectorAll('button')).filter((item) => item.textContent?.includes('Evidence')).at(-1);
  await act(async () => last?.click());
  expect(host.textContent).toContain('New line');
});

test('a session link in the text goes through the panel opener, and a web link stays with the browser', async () => {
  useSessionUIStore.setState({ setCurrentSession: async () => {} });
  let left = 0;
  await render(<div onClickCapture={(event) => openLeadLink(event, () => { left++; })}>
    <a href="openchamber://session/ses_child">chat</a><a href="https://example.com/">site</a>
  </div>);
  const [chat, site] = Array.from(host.querySelectorAll('a'));
  const press = async (link: Element) => {
    const event = new MouseEvent('click', { bubbles: true, cancelable: true });
    await act(async () => { link.dispatchEvent(event); });
    return event.defaultPrevented;
  };
  expect(await press(chat)).toBe(true);
  expect(left).toBe(1);
  expect(await press(site)).toBe(false);
  expect(left).toBe(1);
});
