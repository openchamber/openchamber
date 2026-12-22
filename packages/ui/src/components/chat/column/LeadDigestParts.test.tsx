import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { plugin } from 'bun';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';

import { TooltipProvider } from '@/components/ui/tooltip';
import { RuntimeAPIContext } from '@/contexts/runtimeAPIContext';
import { I18nProvider } from '@/lib/i18n';
import type { Session } from '@/lib/opencode/model';
import type { LeadQuestion } from '@/lib/sessionLead';
import { SyncProvider } from '@/sync/sync-context';
import { createWebAPIs } from '../../../../../web/src/api/index';
import type { QuestionDraft } from './leadDigestDraft';
import type { LeadChild } from './leadTracks';
import type { OverviewState } from './useOverview';

plugin({ name: 'lead-digest-worker-url', setup(build) {
  build.onLoad({ filter: /markdown-shiki\.worker\.ts\?worker&url$/ }, () => ({ contents: 'export default "";', loader: 'js' }));
} });
const { AnsweredQuestionCard, LeadQuestionCard } = await import('./LeadQuestionCard');
const { LeadTrackRow } = await import('./LeadTrackRow');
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
  fetchMock.mockImplementation(input => {
    const path = input instanceof Request ? input.url : String(input);
    if (!path.endsWith('/api/openchamber/control')) return pendingFetch();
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
      news={[]} count={0} questions={null} send={null}>{null}</LeadScope>);
  };
  await show(1);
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

const child = (state: LeadChild['state']): LeadChild => ({
  session: {
    id: 'ses_child', projectID: 'p', directory: '/repo', title: 'Relay cleanup', cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
  } satisfies Session,
  state,
});

test('a track shows what its child session reports and opens that session, and one without a session is plain text', async () => {
  const opened: string[] = [];
  const minute = 60_000;
  await render(
    <ul>
      <LeadTrackRow track={{ id: 'relay', title: 'Relay', line: 'tests on CI', sessionId: 'ses_child' }} child={child({ kind: 'waiting', waitingFor: 'CI run', at: 0, minutes: 20 })} now={5 * minute} onOpen={(entry) => opened.push(entry.session.id)} />
      <LeadTrackRow track={{ id: 'docs', title: 'Docs', line: 'broke the build', sessionId: 'ses_child' }} child={child({ kind: 'failed' })} now={5 * minute} onOpen={() => undefined} />
      <LeadTrackRow track={{ id: 's-1', title: '', line: 'an old `line`', sessionId: undefined }} child={undefined} now={5 * minute} onOpen={() => undefined} />
    </ul>,
  );
  const rows = Array.from(host.querySelectorAll('[data-lead-track]'));
  expect(rows[0].textContent).toBe('Relaytests on CIWaiting: CI run · 5 of ~20 min');
  expect(rows[1].getAttribute('data-lead-track-state')).toBe('failed');
  expect(rows[1].textContent).toContain('Failed');
  expect(rows[2].textContent).toBe('an old line');
  expect(rows[2].querySelector('button')).toBeNull();
  await click(rows[0].querySelector('button') ?? undefined);
  expect(opened).toEqual(['ses_child']);
});
