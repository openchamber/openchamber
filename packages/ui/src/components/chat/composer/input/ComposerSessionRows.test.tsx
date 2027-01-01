import { afterAll, afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { FormRequest, Session } from '@/lib/opencode/model';
import type { PrWatch } from '@/sync/pr-watch';

const dom = installDom(() => new Promise<Response>(() => {}));
const { I18nProvider } = await import('@/lib/i18n');
const { opencodeClient } = await import('@/lib/opencode/client');
const { getRuntimeKey } = await import('@/lib/runtime-switch');
const { getMessageQueueKey, useMessageQueueStore } = await import('@/stores/messageQueueStore');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { applyBackgroundShellEvents, resetBackgroundShells } = await import('@/sync/background-shells');
const { useInputStore } = await import('@/sync/input-store');
const { createChatDraftIdentity, getChatDraftIdentityKey } = await import('@/lib/chatDraftPersistence');
const { useExtensionWaitsStore } = await import('@/sync/extension-waits');
const { usePrWatchStore } = await import('@/sync/pr-watch');
const { useSourceControlProviderRegistry } = await import('@/lib/source-control/providers/registry');
const { githubLikeDescriptor, gitlabLikeDescriptor } = await import('@/lib/source-control/providers/descriptor.fixture');
const { retainTranscript, selectSession, useReadyTranscript } = await import('@/sync/session-select');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useUIStore } = await import('@/stores/useUIStore');
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { ChatColumnSessionContext } = await import('../../chatColumnSession');
const { SessionDocks } = await import('../../column/SessionDocks');
const { SessionActivity } = await import('../ui/SessionActivity');
const { getInlineCommentDraftKey, useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
const sessionActions = await import('@/sync/session-actions');
const { useSelectionStore } = await import('@/sync/selection-store');
const { useFolderMissing } = await import('@/components/session/sidebar/projects/useProjectFolderMissing');
const { ActivityRowContext } = await import('@/hooks/useActivityRow');
const { createActivityRow } = await import('../state/activityRow');
const { ComposerPromptReadOnlyContext } = await import('@/lib/dictation/composerRecording');
const { ExtensionWaitStrip } = await import('../../ExtensionWaitStrip');
const { StatusRowContainer } = await import('../../StatusRowContainer');
const { default: ScrollToBottomButton } = await import('../../components/ScrollToBottomButton');
const { ComposerSessionContext, ComposerSessionHints, ComposerSessionRows } = await import('./ComposerSessionRows');

const session = (id: string): Session => ({
  id, projectID: 'project', directory: '/repo', title: id, cost: 0, time: { created: 1, updated: 1 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: { openchamber: {
    goal: { id: `goal-${id}`, objective: `goal of ${id}`, status: 'active', tokensUsed: 0, turnsUsed: 1 },
    assist: { recap: '', replies: [`reply for ${id}`], forMessageID: 'msg_1', generatedAt: 9 },
  } },
});
const sdk = OpenCode.make({ baseUrl: 'http://rows.test', fetch: () => new Promise<Response>(() => undefined) });
const IDS = ['a', 'b'];
const queueKey = (sessionId: string) => getMessageQueueKey({ runtimeKey: getRuntimeKey(), directory: '/repo', sessionId });
const byId = <T,>(value: (id: string) => T) => new Map(IDS.map((id) => [id, [value(id)]]));

function Transcript({ id }: { id: string }) {
  useEffect(() => retainTranscript(id), [id]);
  useReadyTranscript(id, true);
  return null;
}
const missing = () => Promise.resolve('missing' as const);
const available = () => Promise.resolve('available' as const);
function Probe({ gone }: { gone: boolean }) {
  useFolderMissing('/repo', gone ? missing : available);
  return null;
}

const sentReplies: string[][] = [];
let replyGate: Promise<void> | undefined;
let host: HTMLDivElement;
let root: Root;
let activityRow = createActivityRow();
const column = (id: string, own: { folderMissing?: boolean; agentStatus?: string; settled?: boolean; activity?: boolean; riders?: 'status' | 'return'; keptComposer?: boolean } = {}) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/repo"><I18nProvider><Probe gone={own.folderMissing === true} /><ChatColumnSessionContext.Provider value={{ sessionId: id, directory: '/repo' }}><ActivityRowContext.Provider value={activityRow}>
    <Transcript id="a" />
    {own.riders && <div data-composer-riders="true">
      <ScrollToBottomButton visible={own.riders === 'return'} working onClick={() => {}} />
      <StatusRowContainer />
    </div>}
    <SessionActivity enabled={Boolean(own.activity)}>
    <ComposerSessionRows sessionId={id} directory="/repo" draftOpen={false} folderMissing={own.folderMissing === true} busy={false} agentStatus={own.agentStatus} agentSettled={own.settled !== false}
      composerRows={<p>composer of {id}</p>} composerAgentName={undefined} onEditQueued={() => {}} onSendQueued={() => {}} />
    <div data-composer-hints="">
      <ComposerSessionHints sessionId={id} directory="/repo" draftOpen={false} isMobile={false} repliesHidden={false} onSendReply={async (text) => { sentReplies.push([id, text]); await replyGate; }} onAIReview={() => {}} draftKey={null} videoRow={null} />
    </div>
    <ComposerSessionContext target={null} className="context" isMobile={false} onOpenAttachment={() => {}} surfaceActive />
    <SessionDocks directory="/repo" hidden={false} />
    </SessionActivity>
    {own.keptComposer && <ComposerPromptReadOnlyContext.Provider value={true}>
      <SessionActivity enabled><ExtensionWaitStrip sessionId={id} /></SessionActivity>
    </ComposerPromptReadOnlyContext.Provider>}
  </ActivityRowContext.Provider></ChatColumnSessionContext.Provider></I18nProvider></SyncProvider>,
));
useSessionUIStore.setState({ setCurrentSession: async (id) => { useSessionUIStore.setState({ currentSessionId: id }); } });
const open = (currentSessionId: string | null) => act(async () => useSessionUIStore.setState({ currentSessionId }));
const press = (id: string) => act(async () => selectSession(id, '/repo'));
const button = (text: string) => [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  activityRow = createActivityRow();
  resetBackgroundShells();
  useProjectsStore.setState({ projects: [{ id: 'project', path: '/repo' }] });
  useSelectionStore.setState({ sessionPickedAgents: new Map() });
  useGlobalSessionsStore.setState({ entityById: new Map(IDS.map((id) => [id, session(id)])) });
  useExtensionWaitsStore.setState({ bySession: byId((id) => ({ waitId: `wait-${id}`, sessionID: id, directory: '/repo', source: 'x', extension: 'x', title: `wait of ${id}`, label: null, startedAt: 1, status: 'waiting' })) });
  usePrWatchStore.setState({ bySession: byId((id) => ({ sessionID: id, directory: '/repo', url: `https://example.com/${id}/pull/1`, number: id === 'a' ? 71 : 72, title: id, status: 'pending', startedAt: 1 })) });
  useMessageQueueStore.setState({ queuedMessages: { [queueKey('a')]: [{ id: 'q1', content: 'queued in a', text: 'queued in a', createdAt: 1 }] } });
  await open('a');
  await column('a', { folderMissing: true, agentStatus: 'next goes to plan' });
  await act(async () => {
    getSyncChildStores().getChild('/repo')?.setState({ session: IDS.map(session) });
    applyBackgroundShellEvents('/repo', IDS.flatMap((id) => [1, 2].map((n) => ({
      type: 'shell.started' as const, properties: { shell: { id: `sh_${id}${n}`, sessionID: id, command: `run ${id}${n}`, file: '/tmp/x', startedAt: 1 } },
    }))));
    for (const id of IDS) applyBackgroundShellEvents('/repo', [1, 2].map((n) => ({
      type: 'message.tool.transition' as const,
      properties: { sessionID: id, messageID: 'msg_1', partID: `call_${id}${n}`, transition: { kind: 'success' as const, output: '', metadata: { status: 'running', shellID: `sh_${id}${n}` }, executed: true, end: 1 } },
    })));
  });
  await open('b');
  await column('b', { folderMissing: true });
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  resetBackgroundShells();
  selectSession(useSessionUIStore.getState().currentSessionId ?? '', null);
  await open(null);
});
afterAll(() => dom.restore());

const OF_A = ['goal of a', 'wait of a', '#71', 'queued in a', 'next goes to plan'];

test('identical done hints keep their pill, label and quick action while switching chats', async () => {
  const sessions = IDS.map(id => ({
    ...session(id), metadata: { openchamber: { work: { state: 'open', suggestDoneAt: 9 } } },
  }));
  await act(async () => {
    resetBackgroundShells();
    useExtensionWaitsStore.setState({ bySession: new Map() });
    usePrWatchStore.setState({ bySession: new Map() });
    useMessageQueueStore.setState({ queuedMessages: {} });
    getSyncChildStores().getChild('/repo')?.setState({ session: sessions });
  });
  await column('b', { activity: true });
  const part = () => host.querySelector<HTMLButtonElement>('[data-activity-part=done]')!;
  const action = () => host.querySelector<HTMLButtonElement>('.oc-activity-quick button')!;
  const label = part().querySelector('span');
  const mark = action();
  expect(mark.textContent).toContain('Mark done');
  await act(async () => part().click());
  await press('a');
  expect(part().querySelector('span') === label).toBe(true);
  expect(action() === mark).toBe(true);
  expect(mark.closest('[inert]')).not.toBeNull();
  expect(part().getAttribute('aria-expanded')).toBe('false');
  await open('a');
  await column('a', { activity: true });
  expect(part().querySelector('span') === label).toBe(true);
  expect(action() === mark).toBe(true);
  expect(mark.closest('[inert]')).toBeNull();
});

test('a wait needs a collapsible heading only while it has neighbours of the same kind', async () => {
  await open('a');
  await column('a', { activity: true });
  const waits = useExtensionWaitsStore.getState().bySession.get('a')!;
  const section = () => host.querySelector('[data-section=wait]')!;
  const heading = () => section().querySelector<HTMLButtonElement>('.oc-activity-heading');
  await act(async () => host.querySelector<HTMLButtonElement>('[data-activity-part=wait]')!.click());
  expect(heading()).toBeNull();
  expect(section().textContent?.split('wait of a')).toHaveLength(2);
  expect(section().textContent).toContain('Stop waiting');
  expect(host.querySelector('[data-section=queue] .oc-activity-heading')).toBeNull();
  await act(async () => useExtensionWaitsStore.setState({ bySession: new Map([['a', [...waits, { ...waits[0], waitId: 'second' }]]]) }));
  expect(heading()?.textContent).toContain('2');
  expect(section().querySelector('.oc-activity-header .oc-activity-group-action')?.textContent).toBe('Stop all');
  expect(section().querySelector('.oc-activity-fold')?.textContent).not.toContain('Stop all');
  await act(async () => heading()!.click());
  expect(section().querySelector('.oc-activity-group-action')).toBeNull();
  expect(heading()?.getAttribute('aria-expanded')).toBe('false');
  await act(async () => useExtensionWaitsStore.setState({ bySession: new Map([['a', [...waits]]]) }));
  expect(heading()).toBeNull();
  expect(section().querySelector('button')?.closest('[inert]')).toBeNull();
});

const watch = (own: Partial<PrWatch>): PrWatch => ({ sessionID: 'a', directory: '/repo', url: `https://github.com/o/r/pull/${own.number}`, number: 1, title: '', status: 'pending', startedAt: 1, ...own });
const watching = async (watches: PrWatch[], activity = true) => {
  await open('a');
  await act(async () => usePrWatchStore.setState({ bySession: new Map([['a', watches]]) }));
  await column('a', { activity });
};
const watchRows = () => [...host.querySelectorAll('[data-section=watch] .oc-composer-row')];
const watchToggle = (row: Element) => row.querySelector<HTMLButtonElement>('button[aria-expanded]');
const shownText = (row: Element) => {
  const copy = document.createElement('div');
  copy.innerHTML = row.innerHTML;
  copy.querySelectorAll('.sr-only').forEach((node) => node.remove());
  return copy.textContent;
};

test('watched pull requests open independently and keep their state in the accessible name while closed', async () => {
  const first = watch({ number: 11, title: 'Fix the login', status: 'pending' });
  const second = watch({ number: 12, title: 'Speed up the list', status: 'failed' });
  await watching([first, second]);
  const state = () => watchRows().map((row) => watchToggle(row)?.getAttribute('aria-expanded'));
  const toggle = (index: number) => act(async () => watchToggle(watchRows()[index])!.click());
  expect(state()).toEqual(['false', 'false']);
  expect(watchRows().map(shownText)).toEqual(['#11Fix the login', '#12Speed up the list']);
  expect(watchToggle(watchRows()[0])?.textContent).toBe('#11Fix the loginchecks running');
  expect(watchToggle(watchRows()[1])?.textContent).toBe('#12Speed up the lista check failed');
  await toggle(0);
  expect(state()).toEqual(['true', 'false']);
  expect(watchRows().map(shownText)).toEqual(['#11Fix the loginchecks runningStop watching', '#12Speed up the list']);
  await toggle(1);
  expect(state()).toEqual(['true', 'true']);
  await toggle(0);
  expect(state()).toEqual(['false', 'true']);
  expect(shownText(watchRows()[0])).toBe('#11Fix the login');
  expect(watchRows().map((row) => row.querySelector('.oc-watch-touch button')?.textContent)).toEqual([undefined, 'Stop watching']);
});

test('a single watched pull request shows the same row as one in a list', async () => {
  const only = watch({ number: 11, title: 'Fix the login' });
  await watching([only, watch({ number: 12, title: 'Speed up the list' })]);
  const markup = () => watchRows()[0].outerHTML.replace(/ (?:id|aria-describedby)="[^"]*"/g, '');
  const inList = markup();
  await watching([only]);
  expect(host.querySelector('[data-section=watch] .oc-activity-heading')).toBeNull();
  expect(watchRows()).toHaveLength(1);
  expect(markup()).toBe(inList);
});

test('the stop button names its pull or merge request by number and stops only that watch', async () => {
  const providers = useSourceControlProviderRegistry.getState();
  const requests: { method?: string; url: string }[] = [];
  const fetch = spyOn(globalThis, 'fetch').mockImplementation(Object.assign((input: RequestInfo | URL, init?: RequestInit) => {
    const url = input instanceof Request ? input.url : String(input);
    if (!url.includes('/api/pr-watch/')) return new Promise<Response>(() => {});
    requests.push({ method: init?.method, url });
    return Promise.resolve(Response.json({}));
  }, { preconnect: () => {} }));
  try {
    await act(async () => useSourceControlProviderRegistry.setState({ ordered: [githubLikeDescriptor(), gitlabLikeDescriptor()] }));
    const merge = watch({ number: 7, title: 'Merge me', url: 'https://gitlab.com/group/app/-/merge_requests/7' });
    await watching([watch({ number: 7, title: 'Pull me' }), merge, watch({ number: 8, title: 'Leave me' })]);
    const stops = () => watchRows().map((row) => row.querySelector<HTMLButtonElement>('.oc-watch-stop')!);
    expect(watchRows().map(shownText)).toEqual(['#7Pull me', '!7Merge me', '#8Leave me']);
    expect(stops().map((stop) => stop.getAttribute('aria-label'))).toEqual(['Stop watching #7', 'Stop watching !7', 'Stop watching #8']);
    await act(async () => stops()[1].click());
    expect(watchRows().map(shownText)).toEqual(['#7Pull me', '#8Leave me']);
    expect(requests).toHaveLength(1);
    expect(requests[0].method).toBe('DELETE');
    const requested = new URL(requests[0].url, 'http://localhost');
    expect(requested.pathname).toBe('/api/pr-watch/sessions/a');
    expect(requested.searchParams.get('url')).toBe(merge.url);
  } finally {
    fetch.mockRestore();
    await act(async () => useSourceControlProviderRegistry.setState(providers, true));
  }
});

test('a watch without a title shows its number and state and has nothing to open', async () => {
  await watching([watch({ number: 11, status: 'passed' }), watch({ number: 12, title: '  ', status: 'waking' }), watch({ number: 13, status: 'unknown' })]);
  expect(watchRows().map(watchToggle)).toEqual([null, null, null]);
  expect(watchRows().map((row) => row.querySelectorAll('.oc-watch-stop').length)).toEqual([1, 1, 1]);
  expect(watchRows().map(shownText)).toEqual(['#11checks passed', '#12waking the agent', '#13waiting for the first result']);
});

test('every state has its icon and color, its words after a tap and its words in the title of the cut line', async () => {
  const statuses = ['pending', 'waking', 'passed', 'failed', 'open', 'unknown'] as const;
  await watching(statuses.map((status, index) => watch({ number: index + 1, title: 'Title', status })));
  expect(watchRows().map((row) => row.querySelector('svg')?.style.color)).toEqual([
    'var(--status-info-text)', 'var(--status-info-text)', 'var(--status-success-text)', 'var(--status-error-text)', 'var(--muted-foreground)', 'var(--muted-foreground)',
  ]);
  const [pending, , passed, failed] = watchRows().map((row) => row.querySelector('svg')?.innerHTML);
  expect(new Set([pending, passed, failed]).size).toBe(3);
  const words = ['checks running', 'waking the agent', 'checks passed', 'a check failed', 'no check results', 'waiting for the first result'];
  expect(watchRows().map((row) => row.querySelector('[dir=auto]')?.getAttribute('title'))).toEqual(words.map((word) => `Title\n${word}`));
  for (const [index, word] of words.entries()) {
    await act(async () => watchToggle(watchRows()[index])!.click());
    expect(shownText(watchRows()[index])).toBe(`#${index + 1}Title${word}Stop watching`);
  }
});

test('outside the card a watched pull request keeps its sentence and its worded stop button', async () => {
  await watching([watch({ number: 11, title: 'Fix the login', status: 'passed' })], false);
  const row = [...host.querySelectorAll('.oc-composer-row')].find((candidate) => candidate.textContent?.includes('#11'))!;
  expect(row.querySelector('span')?.textContent).toBe('Waiting on pull request #11 · checks passed');
  expect([...row.querySelectorAll('button')].map((stop) => stop.textContent)).toEqual(['Stop watching']);
});

test('desktop activity opens the chosen section without folding its neighbours or losing state on close', async () => {
  await open('a');
  await column('a', { activity: true });
  const part = (name: string) => host.querySelector<HTMLButtonElement>(`[data-activity-part="${name}"]`)!;
  const arrow = () => host.querySelector<HTMLButtonElement>('.oc-activity-pill > button:last-child')!;
  expect(host.querySelectorAll('.oc-activity-pill')).toHaveLength(1);
  expect(arrow().getAttribute('aria-expanded')).toBe('false');
  await act(async () => part('jobs').click());
  expect(host.querySelector('[data-section=jobs]')?.textContent).toContain('run a1');
  const jobs = host.querySelector('[data-section=jobs]')!;
  expect(jobs.querySelector('.oc-activity-header .oc-activity-group-action button')?.textContent).toContain('Stop all');
  expect(jobs.querySelector('.oc-activity-heading button')).toBeNull();
  expect(jobs.querySelector('.oc-activity-fold')?.textContent).not.toContain('Stop all');
  await act(async () => part('queue').click());
  expect(part('jobs').getAttribute('aria-expanded')).toBe('true');
  expect(part('queue').getAttribute('aria-expanded')).toBe('true');
  await act(async () => part('jobs').click());
  expect(part('jobs').getAttribute('aria-current')).toBe('true');
  expect(part('queue').getAttribute('aria-expanded')).toBe('true');
  await act(async () => part('jobs').click());
  expect(arrow().getAttribute('aria-expanded')).toBe('false');
  await act(async () => part('queue').click());
  expect(part('jobs').getAttribute('aria-expanded')).toBe('true');
  await act(async () => arrow().click());
  expect(host.querySelector('.oc-activity-card')?.hasAttribute('inert')).toBe(true);
  await act(async () => arrow().click());
  expect(part('queue').getAttribute('aria-expanded')).toBe('true');
  await act(async () => {
    getSyncChildStores().getChild('/repo')?.setState({ permission: { a: [{ id: 'per_a', sessionID: 'a', action: 'webfetch', resources: ['https://example.com/'] }] } });
  });
  expect(part('permission').getAttribute('aria-expanded')).toBe('true');
  expect(part('jobs').getAttribute('aria-expanded')).toBe('true');
  await act(async () => arrow().click());
  const store = getSyncChildStores().getChild('/repo')!;
  const first = store.getState().permission.a![0];
  const pending = (id: string) => ({ permission: { a: [first, { ...first, id }] } });
  await act(async () => store.setState(pending('per_second')));
  expect(part('permission').getAttribute('aria-expanded')).toBe('true');
  expect(part('permission').getAttribute('aria-label')).toContain('2');
  await act(async () => arrow().click());
  await act(async () => store.setState(pending('per_second')));
  expect(arrow().getAttribute('aria-expanded')).toBe('false');
  await act(async () => store.setState(pending('per_third')));
  expect(part('permission').getAttribute('aria-expanded')).toBe('true');
  await open('b');
  await column('b', { activity: true });
  expect(part('queue')).toBeNull();
  expect(part('permission')).toBeNull();
  expect(arrow().getAttribute('aria-expanded')).toBe('false');
});

const work = async (entries: 'wait' | 'none', riders: 'status' | 'return' = 'status') => {
  await act(async () => {
    resetBackgroundShells();
    if (entries === 'none') useExtensionWaitsStore.setState({ bySession: new Map() });
    usePrWatchStore.setState({ bySession: new Map() });
    useMessageQueueStore.setState({ queuedMessages: {} });
    getSyncChildStores().getChild('/repo')!.setState({
      session: IDS.map((id) => ({ ...session(id), metadata: {} })),
      session_status: { a: { type: 'busy' } },
      message: { a: [{ id: 'msg_1', sessionID: 'a', role: 'assistant', agent: 'build', providerID: 'p', modelID: 'opus', time: { created: 1 } }] },
      part: { msg_1: [{ id: 'call_1', sessionID: 'a', messageID: 'msg_1', callID: 'call_1', type: 'tool', tool: 'shell', state: { status: 'running', input: {}, time: { start: 1 } } }] },
    });
  });
  await open('a');
  await column('a', { activity: true, riders });
  activityRow.attachRuler(host.querySelector<HTMLElement>('[data-composer-riders]')!);
};
const activity = {
  card: () => host.querySelector<HTMLElement>('.oc-activity-card'),
  sections: () => [...host.querySelectorAll<HTMLElement>('.oc-activity-card > [data-section]')].map((section) => section.dataset.section),
  toggle: () => host.querySelector<HTMLButtonElement>('[data-activity-toggle]')!,
  status: () => host.querySelector('[role=status][aria-label]')?.getAttribute('aria-label'),
};
const isOpen = () => activity.card()?.hasAttribute('inert') === false;

test('the card holds only the entries after the status drops the model', async () => {
  await work('wait');
  expect(activity.status()).toBe('Opus is running a command');
  await act(async () => activityRow.dropModel());
  expect(activity.status()).toBe('Running a command');
  expect(activity.sections()).toEqual(['wait']);
});

for (const entries of ['wait', 'none'] as const) test(`the phone names the model in the status and the return button until it is cut, with ${entries === 'wait' ? 'a' : 'no'} pill`, async () => {
  useUIStore.setState({ isMobile: true });
  try {
    await work(entries, 'return');
    const lines = () => [activity.status(), host.querySelector('[data-scroll-return]')?.textContent];
    expect(lines()).toEqual(['Opus is running a command', 'Opus is running a command']);
    await act(async () => activityRow.dropModel());
    expect(lines()).toEqual(['Running a command', 'Running a command']);
    expect(host.querySelectorAll('.oc-activity-pill')).toHaveLength(entries === 'wait' ? 1 : 0);
  } finally {
    useUIStore.setState({ isMobile: false });
  }
});

test('a retry reads the same in the status and the return button', async () => {
  await work('wait', 'return');
  await act(async () => getSyncChildStores().getChild('/repo')!.setState({ session_status: { a: { type: 'retry', attempt: 3, next: 0, message: '' } } }));
  expect(activity.status()).toBe('Retrying (attempt 3)');
  expect(host.querySelector('[role=status][aria-label]')?.textContent).toBe('Retrying (attempt 3)');
  expect(host.querySelector('[data-scroll-return]')?.textContent).toBe('Retrying (attempt 3)');
  expect(activity.sections()).toEqual(['wait']);
});

const idle = () => act(async () => {
  const store = getSyncChildStores().getChild('/repo')!;
  store.setState({ session_status: { a: { type: 'idle' } }, part: {}, message: {} });
});

test('the focus of a status that leaves goes to the arrow, or to the slot without a pill', async () => {
  host.dataset.composerSlot = '';
  await work('wait');
  const arrow = host.querySelector('[data-activity-arrow]');
  expect(activity.toggle().getAttribute('aria-label')).not.toBe(arrow?.getAttribute('aria-label'));
  activity.toggle().focus();
  await idle();
  expect(activity.toggle()).toBeNull();
  expect(document.activeElement).toBe(arrow);

  await work('wait');
  activity.toggle().focus();
  await act(async () => useExtensionWaitsStore.setState({ bySession: new Map() }));
  expect(activity.toggle()).toBeNull();
  expect(document.activeElement).toBe(host);
  await act(async () => host.blur());
  expect(host.hasAttribute('tabindex')).toBe(false);
});

test('a status that leaves without the focus does not take it', async () => {
  await work('wait');
  await idle();
  expect(document.activeElement).toBe(document.body);
});

test('the status opens the card at the first entry and closes it again', async () => {
  await work('wait');
  expect(activity.toggle().getAttribute('aria-controls')).toBe(activity.card()!.id);
  await act(async () => activity.toggle().click());
  expect(isOpen()).toBe(true);
  expect(activity.toggle().getAttribute('aria-expanded')).toBe('true');
  expect(host.querySelector('[data-activity-part=wait]')?.getAttribute('aria-current')).toBe('true');
  await act(async () => activity.toggle().click());
  expect(isOpen()).toBe(false);
  expect(activity.toggle().getAttribute('aria-expanded')).toBe('false');
});

test('with nothing pending the status is no button, also after it drops the model', async () => {
  await work('none');
  await act(async () => activityRow.dropModel());
  expect(activity.status()).toBe('Running a command');
  expect(activity.card()).toBeNull();
  expect(activity.toggle()).toBeNull();
});

test('an open card and the status button go when the last entry leaves', async () => {
  await work('wait');
  await act(async () => activity.toggle().click());
  expect(isOpen()).toBe(true);
  await act(async () => useExtensionWaitsStore.setState({ bySession: new Map() }));
  expect(activity.card()).toBeNull();
  expect(activity.toggle()).toBeNull();
});

test('entries show a count from two up, pull request watches included', async () => {
  await work('wait');
  const [wait] = useExtensionWaitsStore.getState().bySession.get('a')!;
  const watch = { sessionID: 'a', directory: '/repo', url: 'https://example.com/a/pull/1', number: 71, title: 'a', status: 'pending' as const, startedAt: 1 };
  const show = (waits: number, watches: number) => act(async () => {
    useExtensionWaitsStore.setState({ bySession: new Map([['a', Array.from({ length: waits }, (_, n) => ({ ...wait, waitId: `w${n}` }))]]) });
    usePrWatchStore.setState({ bySession: new Map([['a', Array.from({ length: watches }, (_, n) => ({ ...watch, url: `https://example.com/a/pull/${n}` }))]]) });
  });
  const counts = () => ['wait', 'watch'].map((kind) => host.querySelector(`[data-activity-part=${kind}] small`)?.textContent);
  await show(1, 1);
  expect(counts()).toEqual([undefined, undefined]);
  await show(2, 3);
  expect(counts()).toEqual(['2', '3']);
});

test('a composer kept behind the read-only banner draws no pill or card and leaves those on screen working', async () => {
  await work('wait');
  const drawn = () => ['.oc-activity-pill', '.oc-activity-card'].map((part) => host.querySelectorAll(part).length);
  await column('a', { activity: true, riders: 'status', keptComposer: true });
  expect(drawn()).toEqual([1, 1]);
  await column('a', { activity: true, riders: 'status' });
  expect(drawn()).toEqual([1, 1]);
  await act(async () => activity.toggle().click());
  expect(isOpen()).toBe(true);
});

test('the status and the return button count a relative retry down to one deadline', async () => {
  const retry = (attempt: number) => act(async () => getSyncChildStores().getChild('/repo')!.setState({ session_status: { a: { type: 'retry', attempt, next: 30_000, message: '' } } }));
  const lines = () => ['[role=status][aria-label]', '[data-scroll-return]'].map((line) => host.querySelector(line)?.textContent);
  await work('wait');
  jest.useFakeTimers();
  try {
    await retry(1);
    await act(async () => { jest.advanceTimersByTime(10_000); });
    await column('a', { activity: true, riders: 'return' });
    expect(lines()).toEqual(['Retrying in 20s', 'Retrying in 20s']);
    await retry(2);
    expect(lines()).toEqual(['Retrying in 30s (attempt 2)', 'Retrying in 30s (attempt 2)']);
  } finally {
    jest.useRealTimers();
  }
});

test('permission and question coexist, and a single choice and a multi-select both wait for submit', async () => {
  await open('a');
  await column('a', { activity: true });
  const store = getSyncChildStores().getChild('/repo')!;
  const reply = spyOn(sessionActions, 'replyToForm').mockResolvedValue(undefined);
  const options = [{ label: 'Fake timer', value: 'fake' }, { label: 'Real timer', value: 'real' }];
  const part = (kind: string) => host.querySelector<HTMLButtonElement>(`[data-activity-part="${kind}"]`)!;
  try {
    await act(async () => store.setState({
      permission: { a: [{ id: 'per_a', sessionID: 'a', action: 'webfetch', resources: ['https://example.com/'] }] },
      form: { a: [{ id: 'form_a', sessionID: 'a', title: 'Timer?', fields: [{ key: 'timer', type: 'string', options }] }] },
    }));
    expect(part('permission').getAttribute('aria-expanded')).toBe('true');
    expect(part('question').getAttribute('aria-expanded')).toBe('false');
    await act(async () => part('question').click());
    expect(part('permission').getAttribute('aria-expanded')).toBe('true');
    await act(async () => button('Fake timer')!.click());
    expect(reply).not.toHaveBeenCalled();
    await act(async () => button('Submit')!.click());
    expect(reply.mock.calls).toEqual([['a', 'form_a', { timer: 'fake' }]]);
    await act(async () => store.setState({
      permission: {},
      form: { a: [{ id: 'form_b', sessionID: 'a', title: 'Timers?', fields: [{ key: 'timer', type: 'multiselect', options }] }] },
    }));
    await act(async () => button('Real timer')!.click());
    expect(part('question').getAttribute('aria-expanded')).toBe('true');
    await act(async () => host.querySelector('p')!.click());
    expect(part('question').getAttribute('aria-expanded')).toBe('false');
    await act(async () => part('question').click());
    expect(reply).toHaveBeenCalledTimes(1);
    await act(async () => button('Submit')!.click());
    expect(reply.mock.calls[1]).toEqual(['a', 'form_b', { timer: ['real'] }]);
  } finally {
    reply.mockRestore();
  }
});

for (const isMobile of [false, true]) test(`a single choice waits for Submit and stays changeable, phone: ${isMobile}`, async () => {
  await open('a');
  await column('a', { activity: true });
  const store = getSyncChildStores().getChild('/repo')!;
  const reply = spyOn(sessionActions, 'replyToForm').mockResolvedValue(undefined);
  const options = [{ label: 'Fake timer', value: 'fake' }, { label: 'Real timer', value: 'real' }];
  const pick = (label: string) => act(async () => button(label)!.click());
  const pressed = () => options.map(({ label }) => button(label)!.getAttribute('aria-pressed'));
  useUIStore.setState({ isMobile });
  try {
    await act(async () => store.setState({ form: { a: [{ id: `form_one_${isMobile}`, sessionID: 'a', title: 'Timer?', fields: [{ key: 'timer', type: 'string', options }] }] } }));
    await pick('Fake timer');
    expect(reply).not.toHaveBeenCalled();
    expect(pressed()).toEqual(['true', 'false']);
    await pick('Real timer');
    expect(pressed()).toEqual(['false', 'true']);
    await pick('Real timer');
    expect(pressed()).toEqual(['false', 'false']);
    expect(button('Submit')!.disabled).toBe(true);
    await pick('Fake timer');
    await pick('Real timer');
    expect(reply).not.toHaveBeenCalled();
    await pick('Submit');
    expect(reply.mock.calls).toEqual([['a', `form_one_${isMobile}`, { timer: 'real' }]]);
  } finally {
    useUIStore.setState({ isMobile: false });
    reply.mockRestore();
  }
});

for (const isMobile of [false, true]) test(`several questions and a typed answer wait for Submit, phone: ${isMobile}`, async () => {
  await open('a');
  await column('a', { activity: true });
  const store = getSyncChildStores().getChild('/repo')!;
  const reply = spyOn(sessionActions, 'replyToForm').mockResolvedValue(undefined);
  const options = [{ label: 'Fake timer', value: 'fake' }];
  const ask = (id: string, fields: FormRequest['fields']) => act(async () => store.setState({ form: { a: [{ id, sessionID: 'a', title: 'Timer?', fields }] } }));
  useUIStore.setState({ isMobile });
  try {
    await ask(`form_two_${isMobile}`, [{ key: 'one', type: 'string', options }, { key: 'two', type: 'string', options }]);
    await act(async () => button('Fake timer')!.click());
    await act(async () => button('Next')!.click());
    await act(async () => button('Fake timer')!.click());
    expect(reply).not.toHaveBeenCalled();
    await act(async () => button('Submit')!.click());
    expect(reply.mock.calls).toEqual([['a', `form_two_${isMobile}`, { one: 'fake', two: 'fake' }]]);

    await ask(`form_typed_${isMobile}`, [{ key: 'timer', type: 'string', options, custom: true }]);
    await act(async () => button('Other')!.click());
    await act(async () => {
      const box = host.querySelector('textarea')!;
      box.dispatchEvent(new window.FocusEvent('focusin', { bubbles: true }));
      Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')!.set!.call(box, 'mine');
      box.dispatchEvent(new window.KeyboardEvent('keyup', { bubbles: true }));
    });
    expect(reply).toHaveBeenCalledTimes(1);
    await act(async () => button('Submit')!.click());
    expect(reply.mock.calls[1]).toEqual(['a', `form_typed_${isMobile}`, { timer: 'mine' }]);
  } finally {
    useUIStore.setState({ isMobile: false });
    reply.mockRestore();
  }
});

test('a click on Allow once closes the card that opened for the permission', async () => {
  await open('a');
  await column('a', { activity: true });
  const store = getSyncChildStores().getChild('/repo')!;
  const reply = spyOn(sessionActions, 'respondToPermission').mockResolvedValue(undefined);
  await act(async () => store.setState({ permission: { a: [{ id: 'per_a', sessionID: 'a', action: 'webfetch', resources: ['https://example.com/'] }] } }));
  expect(host.querySelector('.oc-activity-card')?.hasAttribute('inert')).toBe(false);
  await act(async () => [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes('Allow once'))!.click());
  expect(reply).toHaveBeenCalledTimes(1);
  reply.mockRestore();
  await act(async () => store.setState({ permission: {} }));
  expect(host.querySelector('.oc-activity-card')?.hasAttribute('inert')).toBe(true);
});

test('every strip shows its last known state with the pressed chat, before the column opens', async () => {
  expect(host.textContent).toContain('goal of b');
  await press('a');
  for (const text of OF_A) expect(host.textContent).toContain(text);
  for (const text of ['goal of b', 'wait of b', '#72', 'reply for b', 'composer of b']) expect(host.textContent).not.toContain(text);
  expect(host.textContent).toContain('Folder repo no longer exists');
});

test('Stop all in a strip shown early stops the commands of the chat on screen', async () => {
  const stop = spyOn(opencodeClient, 'stopBackgroundShells').mockResolvedValue(undefined);
  try {
    await press('a');
    await act(async () => button('Stop all')?.click());
    expect(stop.mock.calls.map(([call]) => [call.sessionID, call.shells.map((shell) => shell.shellID)])).toEqual([['a', ['sh_a1', 'sh_a2']]]);
  } finally {
    stop.mockRestore();
  }
});

test('a strip that writes into the composer waits until the composer belongs to its session', async () => {
  await press('a');
  const queued = () => [...host.querySelectorAll('*')].find((node) => node.children.length === 0 && node.textContent === 'queued in a');
  expect(queued()?.closest('[inert]')).not.toBeNull();
  await open('a');
  await column('a');
  expect(queued()?.closest('[inert]')).toBeNull();
});

test('the strips stay as they are when the column catches up', async () => {
  await press('a');
  expect(host.textContent).toContain('goal of a');
  const commands = () => button('Stop all')?.closest('[role="group"]');
  const shown = commands();
  await open('a');
  await column('a', { folderMissing: true, settled: false });
  expect(shown).toBeTruthy();
  expect(commands()).toBe(shown);
  for (const text of OF_A) expect(host.textContent).toContain(text);
});

test('strips of a session whose chat is not retained wait for the column', async () => {
  await open('a');
  await column('a');
  await press('b');
  expect(host.textContent).toContain('goal of a');
  expect(host.textContent).not.toContain('goal of b');
});

test('a row that finished while its session was hidden does not come back', async () => {
  await act(async () => {
    applyBackgroundShellEvents('/repo', [1, 2].map((n) => ({ type: 'shell.ended' as const, properties: { shellID: `sh_a${n}`, end: { kind: 'removed' as const }, endedAt: 2 } })));
    useExtensionWaitsStore.setState({ bySession: new Map() });
    useSelectionStore.getState().pickSessionAgent('a', 'review');
  });
  await column('b', { folderMissing: false });
  await press('a');
  expect(host.textContent).toContain('goal of a');
  for (const text of ['Background commands', 'wait of a', 'next goes to plan', 'no longer exists']) expect(host.textContent).not.toContain(text);
});

test('the context rows and a pending permission of the pressed chat replace those of the chat it leaves', async () => {
  const comment = (id: string) => ({ id: `c-${id}`, source: 'file' as const, fileLabel: `${id}.ts`, startLine: 1, endLine: 1, code: 'x', language: 'ts', text: `comment in ${id}`, createdAt: 1, sessionKey: id });
  await act(async () => {
    useInlineCommentDraftStore.setState({ drafts: Object.fromEntries(IDS.map((id) => [getInlineCommentDraftKey(getRuntimeKey(), '/repo', id), [comment(id)]])) });
    getSyncChildStores().getChild('/repo')?.setState({ permission: { a: [{ id: 'per_a', sessionID: 'a', action: 'webfetch', resources: ['https://example.com/rm-of-a'] }] } });
  });
  expect(host.textContent).not.toContain('Permission required');
  const reply = spyOn(sessionActions, 'respondToPermission').mockResolvedValue(undefined);
  await press('a');
  expect(host.textContent).toContain('comment in a');
  expect(host.textContent).not.toContain('comment in b');
  expect(host.textContent).toContain('Permission required');
  try {
    await act(async () => [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.includes('Allow once'))?.click());
    expect(reply.mock.calls.map(([sessionId, requestId, response]) => [sessionId, requestId, response])).toEqual([['a', 'per_a', 'once']]);
  } finally {
    reply.mockRestore();
  }
});

test('a session with an empty stack shows none of the rows of the session it replaces', async () => {
  await act(async () => {
    useGlobalSessionsStore.setState({ entityById: new Map(IDS.map((id) => [id, { ...session(id), metadata: id === 'a' ? {} : session(id).metadata }])) });
    getSyncChildStores().getChild('/repo')?.setState({ session: IDS.map((id) => ({ ...session(id), metadata: id === 'a' ? {} : session(id).metadata })) });
    applyBackgroundShellEvents('/repo', [1, 2].map((n) => ({ type: 'shell.ended' as const, properties: { shellID: `sh_a${n}`, end: { kind: 'removed' as const }, endedAt: 2 } })));
    useExtensionWaitsStore.setState({ bySession: new Map([...useExtensionWaitsStore.getState().bySession].slice(1)) });
    usePrWatchStore.setState({ bySession: new Map() });
    useMessageQueueStore.setState({ queuedMessages: {} });
    useSelectionStore.getState().pickSessionAgent('a', 'review');
  });
  await column('b', { folderMissing: false });
  expect(host.textContent).toContain('wait of b');
  await press('a');
  expect(host.querySelector('[data-composer-persistent-rows]')?.textContent).toBe('');
});

test('a request card leaves and shows with its chat, without motion', async () => {
  const permission = (id: string) => [{ id: `per_${id}`, sessionID: id, action: 'webfetch', resources: [`https://example.com/of-${id}`] }];
  await act(async () => { getSyncChildStores().getChild('/repo')?.setState({ permission: { b: permission('b') } }); });
  expect(host.textContent).toContain('Permission required');
  const prototype = window.HTMLElement.prototype;
  const own = Object.getOwnPropertyDescriptor(prototype, 'animate');
  let played = 0;
  Object.defineProperty(prototype, 'animate', { configurable: true, value: () => { played += 1; return { finished: new Promise(() => {}), cancel: () => {} }; } });
  try {
    await press('a');
    expect(host.textContent).toContain('goal of a');
    expect(host.textContent).not.toContain('Permission required');
    await press('b');
    expect(host.textContent).toContain('Permission required');
    expect(played).toBe(0);
    await act(async () => { getSyncChildStores().getChild('/repo')?.setState({ permission: {} }); });
    expect(played).toBeGreaterThan(0);
  } finally {
    if (own) Object.defineProperty(prototype, 'animate', own);
    else Reflect.deleteProperty(prototype, 'animate');
  }
});

test('desktop replies send directly above the editor while activity stays closed', async () => {
  sentReplies.length = 0;
  await column('b', { activity: true });
  expect(host.querySelector('.oc-activity-card')?.hasAttribute('inert')).toBe(true);
  const reply = button('reply for b')!;
  expect(reply.closest('[data-composer-hints]')).not.toBeNull();
  expect(host.querySelectorAll('[data-reply-options] button')).toHaveLength(1);
  expect(reply.closest('.oc-activity-anchor')).toBeNull();
  expect(host.querySelector('[data-activity-part=replies]')).toBeNull();
  await act(async () => reply.click());
  expect(sentReplies).toEqual([['b', 'reply for b']]);
});

test('the ready replies change with the pressed chat and send only to its session', async () => {
  sentReplies.length = 0;
  useMessageQueueStore.setState({ queuedMessages: {} });
  expect(button('reply for b')).toBeDefined();
  await press('a');
  expect(button('reply for b')).toBeUndefined();
  const shown = button('reply for a');
  expect(shown?.closest('[inert]')).not.toBeNull();
  await open('a');
  await column('a');
  expect(button('reply for a')).toBe(shown);
  expect(shown?.closest('[inert]')).toBeNull();
  await act(async () => shown?.click());
  expect(sentReplies).toEqual([['a', 'reply for a']]);
});

test('files waiting in the pressed chat keep its ready replies away from the first frame', async () => {
  useMessageQueueStore.setState({ queuedMessages: {} });
  const identity = createChatDraftIdentity(getRuntimeKey(), '/repo', 'a');
  await act(async () => useInputStore.setState({ attachmentDrafts: new Map([[identity ? getChatDraftIdentityKey(identity) : '', [{ id: 'f', file: new File([''], 'a.txt'), dataUrl: '', mimeType: 'text/plain', filename: 'a.txt', size: 0, source: 'local' }]]]) }));
  await press('a');
  expect(host.textContent).toContain('goal of a');
  expect(button('reply for a')).toBeUndefined();
  await act(async () => useInputStore.setState({ attachmentDrafts: new Map() }));
});

test('replies held by a send that is still running stay held in their own chat only', async () => {
  sentReplies.length = 0;
  useMessageQueueStore.setState({ queuedMessages: {} });
  let release = () => {};
  replyGate = new Promise((resolve) => { release = resolve; });
  const disabled = (id: string) => button(`reply for ${id}`)?.hasAttribute('disabled');
  await act(async () => button('reply for b')?.click());
  expect(disabled('b')).toBe(true);
  await open('a');
  await column('a');
  expect(disabled('a')).toBe(false);
  await open('b');
  await column('b');
  expect(disabled('b')).toBe(true);
  await act(async () => button('reply for b')?.click());
  await open('a');
  await column('a');
  await act(async () => { release(); await replyGate; });
  await open('b');
  await column('b');
  expect(disabled('b')).toBe(false);
  expect(sentReplies).toEqual([['b', 'reply for b']]);
  replyGate = undefined;
});
