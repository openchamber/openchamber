import { afterEach, beforeEach, expect, setSystemTime, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import { TooltipProvider } from '@/components/ui/tooltip';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import type { BoardNeeds } from './LeadBoard';
import type { BoardRow, LeadBoard as Board, LeadBoardState } from '@/hooks/useLeadBoard';
import { useNeedsYou, type SessionAsk } from '@/hooks/useNeedsYou';
import { I18nProvider } from '@/lib/i18n';
import { parseNodeMarks, useNodesStore } from '@/lib/locations/nodes-store';
import { runNextTask } from '@/lib/timing/runNextTask';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useUIStore } from '@/stores/useUIStore';
import { applyGlobalBlockingRequestEvents, useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import type { LeadQuestion } from '@/lib/sessionLead';
import { SyncProvider } from '@/sync/sync-context';
import { createWebAPIs } from '../../../../../web/src/api/index';
import type { QuestionDraft } from './leadDigestDraft';
import type { Squad } from './squadLabels';
import type { OverviewState } from './useOverview';

plugin({ name: 'lead-digest-worker-url', setup(build) {
  build.onLoad({ filter: /markdown-shiki\.worker\.ts\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });
const { AnsweredQuestionCard, LeadQuestionCard } = await import('./LeadQuestionCard');
const { LeadAsks } = await import('./LeadAsks');
const { LeadBoard } = await import('./LeadBoard');
const { LeadScope } = await import('./LeadScope');
const { loadMarkdownRendererModule } = await import('../markdownRendererLoader');
await loadMarkdownRendererModule();

const pendingFetch = () => new Promise<Response>(() => undefined);
const sdk = OpenCode.make({ baseUrl: 'http://digest.test', fetch: pendingFetch });
const apis = createWebAPIs();

let win: Window;
let root: Root;
let host: HTMLElement;
let fetchMock: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;
const descriptors = new Map<string, PropertyDescriptor | undefined>();

beforeEach(() => {
  win = new Window({ url: 'http://localhost/' });
  const globals = {
    window: win, document: win.document, navigator: win.navigator, localStorage: win.localStorage,
    Node: win.Node, Element: win.Element, HTMLElement: win.HTMLElement,
    Event: win.Event, MouseEvent: win.MouseEvent,
    getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win),
    cancelAnimationFrame: win.cancelAnimationFrame.bind(win),
    ResizeObserver: win.ResizeObserver, IS_REACT_ACT_ENVIRONMENT: true,
  };
  for (const key of Object.keys(globals)) descriptors.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.assign(globalThis, globals);
  fetchMock = spyOn(globalThis, 'fetch').mockImplementation(pendingFetch);
  host = document.createElement('div');
  document.body.appendChild(host);
  root = createRoot(host);
});

afterEach(async () => {
  setSystemTime();
  await act(async () => root.unmount());
  fetchMock.mockRestore();
  await win.happyDOM.close();
  for (const [key, descriptor] of descriptors) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

const render = async (node: React.ReactNode): Promise<void> => {
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory="/repo">
      <RuntimeAPIContext.Provider value={apis}>
        <I18nProvider><TooltipProvider>{node}</TooltipProvider></I18nProvider>
      </RuntimeAPIContext.Provider>
    </SyncProvider>,
  ));
};

const buttons = (): HTMLButtonElement[] => Array.from(host.querySelectorAll('button'));
const buttonNamed = (text: string) => buttons().find((button) => button.textContent?.includes(text));
const click = async (element: Element | undefined): Promise<void> => {
  if (!element) throw new Error('nothing to click');
  await act(async () => element.dispatchEvent(new MouseEvent('click', { bubbles: true })));
};

test('team messages share the open queue and stay in place through both stages of a squad refresh', async () => {
  const sessionId = 'ses_lead';
  const poolId = 'pool_check';
  const reads: Array<(response: Response) => void> = [];
  fetchMock.mockImplementation((input, init) => {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.endsWith('/api/openchamber/control')) return pendingFetch();
    if (String(init?.body).includes('lead.boardView')) return Promise.resolve(Response.json(board()));
    return new Promise<Response>(resolve => reads.push(resolve));
  });
  const queue = (title: string) => ({ tasks: [{ key: 'worker', title, state: 'running', role: 'audit', waiting: [] }] });
  const messages = (text: string) => ({ messages: [{ id: 1, at: 1, from: 'worker', to: { role: 'lead' }, recipients: [], text }] });
  type ResponseBody = (ReturnType<typeof queue> & { messageCount?: number }) | ReturnType<typeof messages>;
  const answer = async (revision: number, body: ResponseBody) => {
    const resolve = reads.shift();
    if (!resolve) throw new Error('Missing squad request');
    await act(async () => resolve(Response.json({ sessionId, poolId, revision, ...body })));
  };
  const show = (revision: number) => {
    const overview: OverviewState = {
      data: { sessionId, stale: false, summary: '', summaryAt: null, nextBefore: null, decisions: [], evidence: [],
        pools: [{ poolId, revision, goal: 'Audit', state: 'running', total: 1, running: 1, done: 0, blocked: 0 }],
        refresh: { running: false, needed: false, nextAllowedAt: null, error: null },
        strategy: { enabled: false, running: false, error: null, lastReviewAt: null } },
      busy: null, failed: false, settingsOpen: false, setSettingsOpen: () => {}, reload: () => {}, run: async () => {},
    };
    return render(<LeadScope directory="/repo" sessionId={sessionId} overview={overview} summaryTab={false}
      needs={{ ...needs, count: 0 }} sent={0} needsYou={null} suggestions={null} send={null} />);
  };
  await show(1);
  while (!host.querySelector('[data-lead-pool]')) await act(() => new Promise<void>((resolve) => { runNextTask(resolve); }));
  await click(host.querySelector('[data-lead-pool] button') ?? undefined);
  await answer(1, queue('Check'));
  await click(buttonNamed('Team messages'));
  await answer(1, messages('Started'));
  const first = host.querySelector('article');
  expect(first?.textContent).toContain('Started');
  await show(2);
  expect(host.querySelector('[data-spinner]')).toBeNull();
  await answer(2, queue('Verify'));
  expect(host.querySelector('[data-spinner]')).toBeNull();
  await answer(2, messages('Updated'));
  expect(host.querySelector('article')).toBe(first);
  expect(first?.textContent).toContain('Verify');
  expect(first?.textContent).toContain('Updated');
  await show(3);
  await answer(3, { ...queue('Publish'), messageCount: 1 });
  expect(first?.textContent).toContain('Publish');
  expect(reads).toHaveLength(0);
  await show(4);
  await answer(4, { ...queue('Publish'), messageCount: 2 });
  await answer(4, { messages: [...messages('Updated').messages, { ...messages('Ready').messages[0], id: 2 }] });
  expect(host.querySelectorAll('article')).toHaveLength(2);
  await click(host.querySelector('[role="tab"]') ?? undefined);
  expect(host.querySelector('[data-pool-task]')?.textContent).toContain('Publish');
  expect(reads).toHaveLength(0);
});

const question: LeadQuestion = {
  id: 'relay', title: 'Old relay', about: 'The relay that mobile clients before 2.0 use.', question: 'Keep it for one more release?',
  options: [{ label: 'Drop', effect: 'Old phones stop syncing' }, { label: 'Keep' }], recommended: 'Keep', sessionId: 'ses_child', at: 1,
};

const Card: React.FC<{ picks: string[]; answered: string[] }> = ({ picks, answered }) => {
  const [draft, setDraft] = React.useState<QuestionDraft | undefined>(undefined);
  return (
    <ul>
      <LeadQuestionCard
        item={question}
        origin="Relay cleanup"
        age="5min ago"
        draft={draft}
        disabled={false}
        onPick={(option) => {
          picks.push(option);
          setDraft({ ...draft, note: draft?.note ?? '', pick: option });
        }}
        onNote={(note) => setDraft({ ...draft, note })}
        onOpenNote={() => setDraft({ note: '', ...draft, noteOpen: true })}
        onAnswerWithNote={() => answered.push(draft?.note ?? '')}
      />
    </ul>
  );
};

test('a question card leads with the recommended option, keeps its background folded, and takes a pick and a note together', async () => {
  const picks: string[] = [];
  const answered: string[] = [];
  await render(<Card picks={picks} answered={answered} />);
  expect(host.textContent).toContain('From Relay cleanup · 5min ago');
  expect(host.textContent).toContain('Keep it for one more release?');
  const options = buttons().filter((button) => ['Keep', 'Drop'].some((label) => button.textContent?.startsWith(label)));
  expect(options.map((button) => button.textContent)).toEqual(['Keep (Recommended)', 'Drop']);

  const about = Array.from(host.querySelectorAll('div')).find((node) => node.id && node.textContent?.includes('before 2.0'));
  expect(about?.hidden).toBe(true);
  await click(buttonNamed('Old relay'));
  expect(about?.hidden).toBe(false);
  expect(about?.textContent).toContain('Old phones stop syncing');

  expect(host.querySelector('textarea')).toBeNull();
  await click(host.querySelector('button[aria-label="Add a note to Old relay"]') ?? undefined);
  expect(host.querySelector('textarea')).not.toBeNull();
  await click(buttonNamed('Drop'));
  expect(picks).toEqual(['Drop']);
});

test('a decided card folds to its answer: Change while staged, no Change once sent', async () => {
  const changed: string[] = [];
  await render(
    <ul>
      <AnsweredQuestionCard item={question} draft={{ pick: 'Keep', note: 'until 2.5' }} disabled={false} onChange={() => changed.push('relay')} />
      <AnsweredQuestionCard item={{ ...question, id: 'docs' }} draft={{ note: 'skip it', noteOnly: true }} disabled />
    </ul>,
  );
  const [staged, sent] = Array.from(host.querySelectorAll('[data-lead-question]'));
  expect(staged.textContent).toBe('Old relayKeepChangeuntil 2.5');
  expect(sent.textContent).toBe('Old relayNoteSentskip it');
  expect(host.querySelector('textarea')).toBeNull();
  await click(buttonNamed('Change'));
  expect(changed).toEqual(['relay']);
});

const row = (id: string, extra: Partial<BoardRow> = {}): BoardRow => ({
  id, kind: 'session', title: id, state: 'working', since: 0, cause: null, nodeId: null, sessionId: id, task: null, ...extra,
});
const section = (items: BoardRow[] = [], total = items.length) => ({ total, more: total > items.length, items });
const board = (extra: Partial<Board> = {}): Board => ({
  sessionId: 'ses_lead', at: 10 * 60_000, complete: true, unread: [], asking: 0, asks: [], spend: { tokens: 90_000_000, cost: 12.5, missing: 0, own: 7_000_000 },
  stuckTasks: {}, sections: { stuck: section(), agents: section(), finished: section() }, ...extra,
});
const squad = (poolId: string, extra: Partial<Squad> = {}): Squad => ({ poolId, revision: 1, goal: `Goal of ${poolId}`, state: 'running', total: 7, done: 3, running: 1, blocked: 0, ...extra });
const boardState = (data: Board | undefined, extra: Partial<LeadBoardState> = {}): LeadBoardState => ({
  data, failed: false, missed: [], reload: () => {}, expanded: () => false, more: () => {}, less: () => {}, ...extra,
});
const needs = { count: 2, asks: [], runs: [], runsFailed: false, runsOff: false, reloadRuns: () => {} };
const showBoard = (state: LeadBoardState, { opened = [], squads = [], ...waiting }: Partial<BoardNeeds> & { opened?: string[]; squads?: Squad[] } = {}) => render(
  <LeadBoard state={state} needs={{ ...needs, ...waiting }} needsYou={<p>Your turn</p>} summary={<p>All is well</p>} squads={squads} openSquad={(poolId) => opened.push(poolId)} sessionId="ses_lead" directory="/repo" openTask={({ poolId, key }) => opened.push(`${poolId}/${key}`)} />,
);
const list = (name: string) => host.querySelector(`[data-lead-board="${name}"]`);
const total = (name: string) => list(name)?.querySelector('h3 bdi')?.textContent;

test('the panel reads from the summary through what needs attention to squads, agents and folded finished work', async () => {
  const opened: string[] = [];
  const asked: string[] = [];
  const sections: Board['sections'] = {
    stuck: section([row('Relay', { kind: 'task', state: 'needs decision', task: { poolId: 'pool_b', key: 'relay' }, cause: { code: 'needsLead' } })]),
    agents: section([row('Docs')]),
    finished: section([row('Audit', { state: 'submitted', cause: { code: 'toJudge' } }), row('Old idea', { state: 'dropped' })], 40),
  };
  await showBoard(boardState(board({ sections, stuckTasks: { pool_b: 1 } }), { more: (name) => asked.push(name) }), {
    opened, squads: [squad('pool_a'), squad('pool_b', { title: 'Search' }), squad('pool_old', { state: 'done', running: 0, done: 7, closedAt: 1 })],
  });
  const text = host.textContent ?? '';
  const order = ['All is well', 'Your turn', 'Relay', 'Goal of pool_a', 'Docs', 'Done41'].map((part) => text.indexOf(part));
  expect(order).toEqual([...order].sort((a, b) => a - b));
  expect(order).not.toContain(-1);
  expect(list('stuck')?.textContent).toContain('Waits for the lead’s decision · Search');
  const squads = Array.from(list('squads')?.querySelectorAll('[data-lead-pool]') ?? []);
  expect(squads.map((item) => item.getAttribute('data-lead-pool'))).toEqual(['pool_b', 'pool_a']);
  expect(squads[0].textContent).toContain('1 stuck');
  await click(squads[1].querySelector('button') ?? undefined);
  await click(list('stuck')?.querySelector('button') ?? undefined);
  expect(opened).toEqual(['pool_a', 'pool_b/relay']);
  expect(list('finished')?.querySelectorAll('li')).toHaveLength(0);
  await click(list('finished')?.querySelector('button') ?? undefined);
  expect(list('finished')?.querySelectorAll('li')).toHaveLength(3);
  expect(list('finished')?.textContent).not.toContain('check it');
  await click(host.querySelector('[data-board-more="finished"]') ?? undefined);
  expect(asked).toEqual(['finished']);
});

test('a board that could not read everything says so, and a failed update keeps and dates the old one', async () => {
  await showBoard(boardState(board({ unread: ['squads'], complete: false })), { count: 0 });
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t read: squads.');
  expect(host.textContent).not.toContain('No work yet');
  await showBoard(boardState(board({ sections: { ...board().sections, agents: section([row('Docs')]) } }), { failed: true }));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t update the board.');
  expect(list('agents')?.textContent).toContain('Docs');
  await showBoard(boardState(undefined, { failed: true }));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t load the board.');
});

test('a waiting workflow run without its card never reads as nothing to do', async () => {
  await showBoard(boardState(board({ asking: 1 })), { count: 0, runsOff: true });
  expect(host.textContent).toContain('workflows are turned off in Settings');
  expect(host.textContent).not.toContain('No work yet');
  let read = 0;
  await showBoard(boardState(board(), { reload: () => { read += 1; } }), { count: 0, runsFailed: true, reloadRuns: () => { read += 1; } });
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t read: workflows.');
  expect(host.textContent).not.toContain('No work yet');
  await click(host.querySelector('[role="status"] button') ?? undefined);
  expect(read).toBe(2);
});

const session = (id: string, parentID?: string): Session => ({
  parentID,
  id, directory: '/repo', projectID: 'project', title: `Title of ${id}`, time: { created: 1, updated: 1 }, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
});
const Asks = () => {
  const { asks, count } = useNeedsYou('ses_lead', '/repo', 'lead');
  return <><output>{count}</output><ul><LeadAsks asks={asks} /></ul></>;
};
const asked = () => Array.from(host.querySelectorAll('[data-lead-ask]')).map((item) => item.getAttribute('data-lead-ask'));

test('a session of the lead that waits for a permission or an answer is one row and one in the count until it is answered', async () => {
  useGlobalSessionsStore.getState().applySnapshot([session('ses_lead'), session('ses_a', 'ses_lead'), session('ses_deep', 'ses_a'), session('ses_other')], [], 'ready');
  const permission = (sessionID: string, id: string) => ({ type: 'permission.asked' as const, properties: { id, sessionID, action: 'bash', resources: ['rm -rf build'] } });
  try {
    await render(<Asks />);
    expect(host.querySelector('output')?.textContent).toBe('0');
    await act(async () => applyGlobalBlockingRequestEvents('/repo', [
      permission('ses_a', 'per_1'), permission('ses_a', 'per_2'), permission('ses_other', 'per_3'), permission('ses_lead', 'per_4'), permission('ses_late', 'per_5'),
      { type: 'form.created', properties: { form: { id: 'form_1', sessionID: 'ses_deep', title: 'Which port?', fields: [{ key: 'port', type: 'string' }] } } },
    ]));
    expect([host.querySelector('output')?.textContent, asked()]).toEqual(['2', ['ses_a', 'ses_deep']]);
    expect(host.querySelector('[data-lead-ask="ses_a"]')?.textContent).toContain('Title of ses_a');
    expect(host.querySelector('[data-lead-ask="ses_a"]')?.textContent).toContain('rm -rf build');
    expect(host.querySelector('[data-lead-ask="ses_deep"]')?.textContent).toContain('Which port?');
    expect(host.querySelectorAll('[data-lead-ask="ses_a"] button')).toHaveLength(1);
    await act(async () => useGlobalSessionsStore.getState().upsertSession(session('ses_late', 'ses_lead')));
    expect(asked()).toEqual(['ses_a', 'ses_late', 'ses_deep']);
    await act(async () => applyGlobalBlockingRequestEvents('/repo', [
      { type: 'permission.replied', properties: { sessionID: 'ses_a', requestID: 'per_1' } },
      { type: 'permission.replied', properties: { sessionID: 'ses_late', requestID: 'per_5' } },
    ]));
    expect(asked()).toEqual(['ses_a', 'ses_deep']);
    await act(async () => applyGlobalBlockingRequestEvents('/repo', [{ type: 'permission.replied', properties: { sessionID: 'ses_a', requestID: 'per_2' } }]));
    expect([host.querySelector('output')?.textContent, asked()]).toEqual(['1', ['ses_deep']]);
  } finally {
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    useGlobalBlockingRequestsStore.setState({ bySession: new Map() });
  }
});

const asksIn = (sessionId: string): SessionAsk => ({ sessionId, nodeId: null, ask: { kind: 'permission', request: { id: 'per_1', sessionID: sessionId, action: 'bash', resources: [], save: [] } } });

test('a waiting session leaves its section at once, and one the panel cannot read is named', async () => {
  const sections = { ...board().sections, stuck: section([row('Docs'), row('Relay')], 14), agents: section([row('Site')]) };
  await showBoard(boardState(board({ sections })), { asks: [asksIn('Docs'), asksIn('Site')] });
  expect(total('stuck')).toBe('13');
  expect(list('stuck')?.textContent).not.toContain('Docs');
  expect(list('agents')).toBeNull();
  const earlier = row('first', { kind: 'task', state: 'needs decision', sessionId: 'Docs', task: { poolId: 'pool_1', key: 'first' } });
  await showBoard(boardState(board({ sections: { ...sections, stuck: section([earlier]) } })), { asks: [asksIn('Docs')] });
  expect(total('stuck')).toBe('1');
  await showBoard(boardState(board(), { missed: [{ sessionId: 'ses_x', title: 'Relay', nodeId: null }] }), { count: 0 });
  expect(host.querySelector('[role="status"]')?.textContent).toContain('waits for your answer in “Relay”');
  expect(host.textContent).not.toContain('No work yet');
});

const emptyOverview: OverviewState = {
  data: undefined, busy: null, failed: false, settingsOpen: false, setSettingsOpen: () => {}, reload: () => {}, run: async () => {},
};
type OverviewData = NonNullable<OverviewState['data']>;
const showSummary = (refresh: Partial<OverviewData['refresh']>, summary = '', stale = false, directory = '/repo', failed = false) => {
  const overview: OverviewState = {
    ...emptyOverview, failed,
    data: {
      sessionId: 'ses_lead', stale, summary, summaryAt: summary ? 900 : null, summaryOutdated: stale,
      pools: [], decisions: [], evidence: [], nextBefore: null,
      refresh: { running: false, needed: true, nextAllowedAt: 1000, error: null, ...refresh },
      strategy: { enabled: false, running: false, error: null, lastReviewAt: null },
    },
  };
  return render(<LeadScope directory={directory} sessionId="ses_lead" overview={overview} summaryTab={false}
    needs={{ ...needs, count: 0 }} sent={0} needsYou={null} suggestions={null} send={null} />);
};
for (const [reason, message] of [
  ['not-configured', 'No Small Model is set to write the summary.'],
  ['no-response', 'The selected Small Model did not respond.'],
  [undefined, 'Could not write the summary.'],
] as const) {
  test(`Small Model settings open from a ${reason ?? 'legacy'} summary error`, async () => {
    await showSummary({ error: 'unavailable', reason });
    expect(host.querySelector('[data-lead-intro] [role="status"]')?.textContent).toBe(`${message} Small model settings`);
    const previous = useUIStore.getState();
    try {
      await click(buttonNamed('Small model settings'));
      expect(useUIStore.getState().isSettingsDialogOpen).toBe(true);
      expect(useUIStore.getState().settingsJumpRequest).toEqual({ page: 'sessions', itemId: 'sessions.small-model' });
    } finally {
      useUIStore.setState(previous);
    }
  });
}
test('a remote summary names its own machine and never links to the host settings', async () => {
  const previous = useNodesStore.getState();
  const id = '123456789abc';
  try {
    useNodesStore.getState().applyMarks(parseNodeMarks([{ id, name: 'Lab Mac', state: 'complete', reach: 'online' }]) ?? []);
    for (const reason of ['not-configured', 'no-response'] as const) {
      await showSummary({ error: 'unavailable', reason }, '', false, `/nodes/${id}/repo`);
      const note = host.querySelector('[data-lead-intro] [role="status"]');
      expect(note?.textContent).toContain('Lab Mac');
      expect(note?.querySelector('button')).toBeNull();
    }
  } finally {
    await act(async () => useNodesStore.setState(previous));
  }
});
test('a failed join cannot turn a running generation into a summary failure', async () => {
  await showSummary({ running: true, error: 'failed' }, 'Previous result', false, '/repo', true);
  expect(host.querySelector('[data-lead-intro]')?.textContent).toContain('Previous result');
  expect(host.querySelector('[data-lead-intro] [role="status"]')).toBeNull();
});
test('failed and refused summaries explain the gap without blaming the model settings', async () => {
  for (const error of ['trust', 'failed'] as const) {
    await showSummary({ error });
    expect(host.querySelector('[data-lead-intro] [role="status"]')?.textContent).toBe('Could not write the summary.');
    expect(buttonNamed('Small model settings')).toBeUndefined();
  }
});
test('a running attempt, a pending first summary and a current summary show no failure', async () => {
  await showSummary({ running: true, error: 'failed' });
  expect(host.querySelector('[data-lead-intro]')).toBeNull();
  await showSummary({});
  expect(host.querySelector('[data-lead-intro]')).toBeNull();
  await showSummary({ needed: false, error: 'unavailable', reason: 'not-configured' }, 'Offline files now open.');
  expect(host.querySelector('[data-lead-intro]')?.textContent).toContain('Offline files now open.');
  expect(host.querySelector('[data-lead-intro] [role="status"]')).toBeNull();
});
test('VS Code has no summary setup prompt', async () => {
  Object.assign(win, { __VSCODE_CONFIG__: { panelType: 'chat' } });
  await showSummary({ error: 'unavailable', reason: 'not-configured' });
  expect(host.querySelector('[data-lead-intro]')).toBeNull();
});
test('a failed update keeps the generated summary first without a manual news section', async () => {
  const { reads, wait } = controlReads();
  await showSummary({ error: 'failed' }, 'Offline files now open.', true);
  await wait(1);
  await reads[0].answer(board());
  expect(host.querySelector('[data-lead-intro]')?.textContent).toContain('Offline files now open.');
  expect(host.querySelector('[data-lead-intro] [role="status"]')?.textContent).toBe('Could not update the summary.');
  expect(host.querySelector('[data-lead-intro] time')?.getAttribute('datetime')).toBe(new Date(900).toISOString());
  expect(host.querySelector('[data-lead-sources]')).toBeNull();
  await showSummary({ error: 'unavailable', reason: 'no-response' }, 'Offline files now open.', true);
  expect(host.querySelector('[data-lead-intro]')?.textContent).toContain('Offline files now open.');
  expect(host.querySelector('[data-lead-intro] [role="status"]')?.textContent).toContain('Could not update the summary. The selected Small Model did not respond.');
  expect(buttonNamed('Small model settings')).toBeDefined();
});
const showPage = (waiting: Partial<BoardNeeds> = {}) => render(<LeadScope directory="/repo" sessionId="ses_lead" overview={emptyOverview} summaryTab={false}
  needs={{ ...needs, count: 0, ...waiting }} sent={0} needsYou={<p>Your turn</p>} suggestions={null} send={null} />);
const controlReads = () => {
  const reads: { action: string; answer: (body: Board) => Promise<void> }[] = [];
  let arrived = () => {};
  fetchMock.mockImplementation((input, init) => {
    if (!(input instanceof Request ? input.url : String(input)).endsWith('/api/openchamber/control')) return pendingFetch();
    return new Promise<Response>((resolve) => {
      reads.push({ action: JSON.parse(String(init?.body)).action, answer: (body) => act(async () => resolve(Response.json(body))) });
      arrived();
    });
  });
  return { reads, wait: async (count: number) => {
    while (reads.length < count) await act(() => new Promise<void>((resolve) => { arrived = resolve; }));
    expect(reads.length).toBe(count);
  } };
};

test('an answered session is read again at once and is not reported as unreadable', async () => {
  const { reads, wait } = controlReads();
  await showPage({ count: 1, asks: [asksIn('Docs')] });
  await wait(1);
  const waiting = board({ asks: [{ sessionId: 'Docs', title: 'Docs', nodeId: null }, { sessionId: 'Relay', title: 'Relay', nodeId: null }] });
  await reads[0].answer(waiting);
  expect(host.querySelectorAll('[role="status"]')).toHaveLength(1);
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Relay');
  const answeredAt = Date.now();
  await showPage();
  await wait(2);
  expect(Date.now() - answeredAt).toBeLessThan(1000);
  const late = { ...waiting, asks: [waiting.asks[0]] };
  await reads[1].answer(late);
  expect(host.querySelector('[role="status"]')).toBeNull();
  await showPage({ count: 1, asks: [asksIn('Site')] });
  await wait(3);
  await reads[2].answer(late);
  expect(host.querySelector('[role="status"]')).toBeNull();
  setSystemTime(answeredAt + 120_000);
  await showPage();
  await wait(4);
  await reads[3].answer(late);
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Docs');
});

test('VS Code says why there is no board, keeps what needs the user and asks its server for nothing', async () => {
  const { reads } = controlReads();
  Object.assign(window, { __VSCODE_CONFIG__: {} });
  await showPage({ count: 1 });
  await act(() => new Promise<void>((resolve) => { runNextTask(resolve); }));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('isn’t available in VS Code');
  expect(host.textContent).toContain('Your turn');
  expect(host.querySelector('[data-spinner]')).toBeNull();
  expect(host.querySelector('[data-lead-brief]')).toBeNull();
  expect(reads).toHaveLength(0);
});
