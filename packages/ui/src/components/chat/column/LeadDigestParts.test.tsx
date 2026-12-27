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
import { runNextTask } from '@/lib/timing/runNextTask';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { applyGlobalBlockingRequestEvents, useGlobalBlockingRequestsStore } from '@/sync/global-blocking-requests';
import type { LeadQuestion } from '@/lib/sessionLead';
import { SyncProvider } from '@/sync/sync-context';
import { createWebAPIs } from '../../../../../web/src/api/index';
import type { QuestionDraft } from './leadDigestDraft';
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
    if (!path.endsWith('/api/openchamber/control') || String(init?.body).includes('lead.boardView')) return pendingFetch();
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
      data: { sessionId, directions: [], stale: false, summary: '', summaryAt: null, nextBefore: null, decisions: [], evidence: [],
        pools: [{ poolId, revision, goal: 'Audit', state: 'running', total: 1, running: 1, done: 0, blocked: 0 }],
        refresh: { running: false, needed: false, nextAllowedAt: null, error: null },
        strategy: { enabled: false, running: false, error: null, lastReviewAt: null } },
      busy: null, failed: false, settingsOpen: false, setSettingsOpen: () => {}, reload: () => {}, run: async () => {},
    };
    return render(<LeadScope directory="/repo" sessionId={sessionId} overview={overview} summaryTab={false}
      news={[]} needs={{ ...needs, count: 0 }} sent={0} needsYou={null} suggestions={null} send={null} />);
  };
  await show(1);
  await click(host.querySelector('[data-lead-squads]') ?? undefined);
  await click(host.querySelector('[data-lead-pool]') ?? undefined);
  await answer(1, queue('Check'));
  await click(host.querySelector('[data-squad-view="messages"]') ?? undefined);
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
  await click(host.querySelector('[data-squad-back]') ?? undefined);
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
  id, kind: 'session', title: id, state: 'working', stuck: false, since: 0, cause: null, said: null, model: null, machine: null, nodeId: null, sessionId: id,
  task: null, tokens: null, cost: null, limit: null, attempts: 1, ...extra,
});
const section = (items: BoardRow[] = [], total = items.length) => ({ total, more: total > items.length, items });
const costs = (tokens: number) => ({ landed: 2, dropped: 1, median: 4_000_000, total: { tokens, cost: 0 }, wasted: 0.25 });
const board = (extra: Partial<Board> = {}): Board => ({
  sessionId: 'ses_lead', at: 10 * 60_000, complete: true, unread: [], asking: 0, asks: [], spend: { tokens: 90_000_000, cost: 12.5, missing: 0, own: 7_000_000 },
  budget: { project: '/repo', spent: { tokens: 30_000_000, cost: 0 }, cap: { tokens: 40_000_000 }, percent: 75, asked: null, today: costs(1), week: costs(1) },
  sections: { stuck: section(), working: section(), landing: section(), planned: section(), done: section(), dropped: section() }, ...extra,
});
const boardState = (data: Board | undefined, extra: Partial<LeadBoardState> = {}): LeadBoardState => ({
  data, failed: false, missed: [], reload: () => {}, expanded: () => false, more: () => {}, less: () => {}, saveCap: async () => {}, ...extra,
});
const needs = { count: 2, asks: [], runs: [], runsFailed: false, runsOff: false, reloadRuns: () => {} };
const showBoard = (state: LeadBoardState, opened: string[] = [], waiting: Partial<BoardNeeds> = {}) => render(
  <LeadBoard state={state} needs={{ ...needs, ...waiting }} needsYou={null} summary={null} sessionId="ses_lead" directory="/repo" openTask={({ poolId, key }) => opened.push(`${poolId}/${key}`)} />,
);
const tile = (name: string) => host.querySelector(`[data-board-tile="${name}"] span`)?.textContent;
const list = (name: string) => host.querySelector(`[data-lead-board="${name}"]`);

test('the board names what is stuck and why, keeps finished work to the newest, folds dropped work and opens a squad task', async () => {
  const opened: string[] = [];
  const asked: string[] = [];
  const sections: Board['sections'] = {
    ...board().sections,
    stuck: section([row('Relay', {
      kind: 'task', task: { poolId: 'pool_1', key: 'relay' }, stuck: true, cause: { code: 'budgetStopped', count: 9_000_000, of: 8_000_000 }, said: 'Tests hang', tokens: 9_000_000, limit: 8_000_000, attempts: 2,
    })]),
    done: section([row('d1'), row('d2'), row('d3'), row('d4')], 1286),
    dropped: section([row('old idea')], 3),
  };
  await showBoard(boardState(board({ sections }), { more: (name) => asked.push(name) }), opened);
  expect(['needs', 'stuck', 'working', 'done'].map(tile)).toEqual(['2', '1', '0', '1,286']);
  const stuck = list('stuck')?.querySelector('li');
  for (const text of ['Relay', 'Stopped at its limit: 9M of 8M tokens. The lead decides.', 'Tests hang', 'Attempt 2']) expect(stuck?.textContent).toContain(text);
  await click(stuck?.querySelector('button') ?? undefined);
  expect(opened).toEqual(['pool_1/relay']);
  expect(list('done')?.querySelectorAll('li')).toHaveLength(3);
  await click(host.querySelector('[data-board-more="done"]') ?? undefined);
  expect(asked).toEqual(['done']);
  expect(list('dropped')?.querySelectorAll('li')).toHaveLength(0);
  await click(list('dropped')?.querySelector('button') ?? undefined);
  expect(list('dropped')?.querySelectorAll('li')).toHaveLength(1);
});

test('a board that could not read everything never passes unknown for none, and a failed update keeps and dates the old one', async () => {
  await showBoard(boardState(board({ unread: ['squads'], complete: false, budget: null })));
  expect(tile('working')).toBe('—');
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t read: squads.');
  expect(host.textContent).not.toContain('No work yet');
  expect(host.querySelector('[data-lead-cost="today"]')?.textContent).toContain('—');
  await showBoard(boardState(board({ sections: { ...board().sections, working: section([row('Docs')]) } }), { failed: true }));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t update the board.');
  expect(list('working')?.textContent).toContain('Docs');
  await showBoard(boardState(undefined, { failed: true }));
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t load the board.');
});

test('costs show tokens first, and the daily cap is saved in millions, kept open when saving fails, and removed', async () => {
  const saved: string[] = [];
  let refuse = true;
  await showBoard(boardState(board(), { saveCap: async (cap) => {
    if (refuse) throw new Error('refused');
    saved.push(JSON.stringify(cap));
  } }));
  const figure = (name: string) => host.querySelector(`[data-lead-cost="${name}"]`)?.textContent;
  expect(figure('today')).toBe('Project today30M tokens');
  expect(figure('cap')).toContain('75% used');
  expect(figure('typical')).toContain('4M tokens');
  expect(figure('wasted')).toContain('25%');
  expect(figure('total')).toBe('90M tokens on the work · $12.50 · 7M on the lead itself');
  const edit = () => click(host.querySelector('[data-lead-cap-edit]') ?? undefined);
  await edit();
  expect(host.querySelector('input')?.value).toBe('40');
  const submit = () => act(async () => { host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await submit();
  expect(host.querySelector('[role="alert"]')?.textContent).toContain('Couldn’t save the cap');
  refuse = false;
  await submit();
  expect(host.querySelector('form')).toBeNull();
  await edit();
  await click(host.querySelector('[data-lead-cap-remove]') ?? undefined);
  expect(saved).toEqual(['{"tokens":40000000}', '{"off":true}']);
});

test('a waiting workflow run without its card never reads as nothing to do, and only the lead that asked points at its card', async () => {
  const none = { count: 0 };
  await showBoard(boardState(board({ asking: 1 })), [], { ...none, runsOff: true });
  expect(tile('needs')).toBe('—');
  expect(host.textContent).toContain('workflows are turned off in Settings');
  expect(host.textContent).not.toContain('No work yet');
  let read = 0;
  await showBoard(boardState(board(), { reload: () => { read += 1; } }), [], { ...none, runsFailed: true, reloadRuns: () => { read += 1; } });
  expect(tile('needs')).toBe('—');
  expect(host.querySelector('[role="status"]')?.textContent).toContain('Couldn’t read: workflows.');
  await click(host.querySelector('[role="status"] button') ?? undefined);
  expect(read).toBe(2);
  const budget = { ...board().budget!, asked: { cap: { tokens: 50_000_000 }, by: 'ses_other' } };
  await showBoard(boardState(board({ budget })));
  expect(host.textContent).not.toContain('asks for a new cap');
  await showBoard(boardState(board({ budget })), [], { runs: [{ sessionId: 'ses_other', runId: 'wf_1', from: undefined }] });
  expect(host.textContent).toContain('asks for a new cap: 50M tokens');
});

test('a grouped number is not taken for a thousand times smaller cap', async () => {
  await showBoard(boardState(board()));
  await click(host.querySelector('[data-lead-cap-edit]') ?? undefined);
  const save = () => host.querySelector<HTMLButtonElement>('form button[type="submit"]')?.disabled;
  const type = (value: string) => act(async () => {
    const input = host.querySelector('input')!;
    // React was loaded before this DOM existed, so it does not listen for native input events here.
    const [, props] = Object.entries(input).find(([key]) => key.startsWith('__reactProps'))!;
    props.onChange({ target: { value } });
  });
  for (const [value, refused] of [['1,500', true], ['1.500', true], ['1 500', false], ['1,5', false], ['0.125', false]] as const) {
    await type(value);
    expect([value, save()]).toEqual([value, refused]);
  }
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

test('a waiting session leaves its section at once, and one the panel cannot read is named and never counted as none', async () => {
  const sections = { ...board().sections, stuck: section([row('Docs'), row('Relay')], 14), working: section([row('Site')]) };
  await showBoard(boardState(board({ sections })), [], { count: 2, asks: [asksIn('Docs'), asksIn('Site')] });
  expect(['needs', 'stuck', 'working'].map(tile)).toEqual(['2', '13', '0']);
  expect(list('stuck')?.textContent).not.toContain('Docs');
  expect(list('working')).toBeNull();
  const earlier = row('first', { kind: 'task', state: 'needs decision', stuck: true, sessionId: 'Docs', task: { poolId: 'pool_1', key: 'first' } });
  await showBoard(boardState(board({ sections: { ...sections, stuck: section([earlier]) } })), [], { count: 1, asks: [asksIn('Docs')] });
  expect(tile('stuck')).toBe('1');
  await showBoard(boardState(board(), { missed: [{ sessionId: 'ses_x', title: 'Relay', nodeId: null }] }), [], { count: 0 });
  expect(tile('needs')).toBe('—');
  expect(host.querySelector('[role="status"]')?.textContent).toContain('waits for your answer in “Relay”');
  expect(host.textContent).not.toContain('No work yet');
});

const emptyOverview: OverviewState = {
  data: undefined, busy: null, failed: false, settingsOpen: false, setSettingsOpen: () => {}, reload: () => {}, run: async () => {},
};
const showPage = (waiting: Partial<BoardNeeds> = {}) => render(<LeadScope directory="/repo" sessionId="ses_lead" overview={emptyOverview} summaryTab={false}
  news={[]} needs={{ ...needs, count: 0, ...waiting }} sent={0} needsYou={<p>Your turn</p>} suggestions={null} send={null} />);
const controlReads = () => {
  const reads: { action: string; answer: (body: Board | Board['budget']) => Promise<void> }[] = [];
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

test('a read that started before the cap was saved never brings the old cap back', async () => {
  const { reads, wait } = controlReads();
  const old = board({ sections: { ...board().sections, done: section([row('d1')], 9) } });
  const saved = { ...old.budget!, cap: { tokens: 90_000_000 } };
  const cap = () => host.querySelector('[data-lead-cost="cap"]')?.textContent;
  await showPage();
  await wait(1);
  await reads[0].answer(old);
  expect(cap()).toContain('40M');
  await click(host.querySelector('[data-board-more="done"]') ?? undefined);
  await wait(2);
  await click(host.querySelector('[data-lead-cap-edit]') ?? undefined);
  await act(async () => { host.querySelector('form')?.dispatchEvent(new Event('submit', { bubbles: true, cancelable: true })); });
  await wait(3);
  expect(reads.map(({ action }) => action)).toEqual(['lead.boardView', 'lead.boardView', 'lead.setCap']);
  await reads[2].answer(saved);
  expect(cap()).toContain('90M');
  await reads[1].answer(old);
  expect(cap()).toContain('90M');
  await wait(4);
  await reads[3].answer({ ...old, budget: { ...saved, cap: { tokens: 70_000_000 } } });
  expect(cap()).toContain('70M');
});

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
