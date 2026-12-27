import { afterAll, afterEach, beforeEach, expect, spyOn, test } from 'bun:test';
import { act, useEffect, useState } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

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
const { retainTranscript, selectSession, useReadyTranscript } = await import('@/sync/session-select');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { ChatColumnSessionContext } = await import('../../chatColumnSession');
const { SessionDocks } = await import('../../column/SessionDocks');
const { getInlineCommentDraftKey, useInlineCommentDraftStore } = await import('@/stores/useInlineCommentDraftStore');
const sessionActions = await import('@/sync/session-actions');
const { useSelectionStore } = await import('@/sync/selection-store');
const { useFolderMissing } = await import('@/components/session/sidebar/projects/useProjectFolderMissing');
const { useBtwStore } = await import('@/stores/useBtwStore');
const { ComposerBackgroundWork, ComposerBackgroundWorkSheet, ComposerSessionContext, ComposerSessionHints, ComposerSessionRows } = await import('./ComposerSessionRows');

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

function FoldedWork({ id }: { id: string }) {
  const [openings, setOpenings] = useState(0);
  const composer = { sessionId: id, directory: '/repo', draftOpen: false };
  return <>
    <ComposerBackgroundWork {...composer} besideDraft={false} onOpen={() => setOpenings((current) => current + 1)} />
    <ComposerBackgroundWorkSheet {...composer} openings={openings} />
  </>;
}

const sentReplies: string[][] = [];
let replyGate: Promise<void> | undefined;
let host: HTMLDivElement;
let root: Root;
const column = (id: string, own: { folderMissing?: boolean; agentStatus?: string; settled?: boolean; folded?: boolean } = {}) => act(async () => root.render(
  <SyncProvider sdk={sdk} directory="/repo"><I18nProvider><Probe gone={own.folderMissing === true} /><ChatColumnSessionContext.Provider value={{ sessionId: id, directory: '/repo' }}>
    <Transcript id="a" />
    {own.folded ? <FoldedWork id={id} /> : null}
    <ComposerSessionRows sessionId={id} directory="/repo" draftOpen={false} foldBackgroundWork={own.folded === true} folderMissing={own.folderMissing === true} busy={false} agentStatus={own.agentStatus} agentSettled={own.settled !== false}
      composerRows={<p>composer of {id}</p>} composerAgentName={undefined} onEditQueued={() => {}} onSendQueued={() => {}} />
    <ComposerSessionHints sessionId={id} directory="/repo" draftOpen={false} isMobile={false} repliesHidden={false} onSendReply={async (text) => { sentReplies.push([id, text]); await replyGate; }} onAIReview={() => {}} draftKey={null} videoRow={null} />
    <ComposerSessionContext target={null} className="context" isMobile={false} onOpenAttachment={() => {}} surfaceActive />
    <SessionDocks directory="/repo" hidden={false} />
  </ChatColumnSessionContext.Provider></I18nProvider></SyncProvider>,
));
useSessionUIStore.setState({ setCurrentSession: async (id) => { useSessionUIStore.setState({ currentSessionId: id }); } });
const open = (currentSessionId: string | null) => act(async () => useSessionUIStore.setState({ currentSessionId }));
const press = (id: string) => act(async () => selectSession(id, '/repo'));
const button = (text: string) => [...host.querySelectorAll('button')].find((candidate) => candidate.textContent?.trim() === text);

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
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

const workButton = () => host.querySelector<HTMLButtonElement>('[data-background-work]');
const workSheet = () => document.querySelector('[role="dialog"]');

test('folded background work takes the waits and the commands out of the rows and leaves the rest', async () => {
  await open('a');
  await column('a');
  for (const text of ['wait of a', 'Background commands: 2', 'goal of a', '#71', 'queued in a']) expect(host.textContent).toContain(text);
  expect(workButton()).toBeNull();
  await column('a', { folded: true });
  for (const text of ['wait of a', 'Background commands']) expect(host.textContent).not.toContain(text);
  for (const text of ['goal of a', '#71', 'queued in a']) expect(host.textContent).toContain(text);
  expect(workButton()?.getAttribute('aria-label')).toBe('Waiting on a timer or an extension: 1, Background commands: 2');
});

test('the background work button counts the chat a switch opens, and its sheet lists that chat', async () => {
  await act(async () => applyBackgroundShellEvents('/repo', [{ type: 'shell.ended', properties: { shellID: 'sh_a1', end: { kind: 'removed' }, endedAt: 2 } }]));
  await column('b', { folded: true });
  expect(workButton()?.getAttribute('aria-label')).toContain('Background commands: 2');
  await open('a');
  await column('a', { folded: true });
  expect(workButton()?.getAttribute('aria-label')).toContain('Background commands: 1');
  await act(async () => workButton()?.click());
  for (const text of ['run a2', 'wait of a']) expect(workSheet()?.textContent).toContain(text);
  expect(workSheet()?.textContent).not.toContain('run b1');
});

test('an open background work sheet leaves with its chat and does not come back with it', async () => {
  await column('b', { folded: true });
  await act(async () => workButton()?.click());
  expect(workSheet()?.textContent).toContain('run b1');
  await open('a');
  await column('a', { folded: true });
  expect(workSheet()).toBeNull();
  await open('b');
  await column('b', { folded: true });
  expect(workSheet()).toBeNull();
  await act(async () => workButton()?.click());
  expect(workSheet()?.textContent).toContain('run b1');
});

test('a side question hides the background work of its chat and closes the sheet', async () => {
  await column('b', { folded: true });
  await act(async () => workButton()?.click());
  expect(workSheet()).not.toBeNull();
  const { byParent } = useBtwStore.getState();
  await act(async () => useBtwStore.setState({ byParent: { b: { pending: true } } }));
  expect(workButton()).toBeNull();
  expect(workSheet()).toBeNull();
  await act(async () => useBtwStore.setState({ byParent }));
  expect(workButton()).not.toBeNull();
  expect(workSheet()).toBeNull();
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
