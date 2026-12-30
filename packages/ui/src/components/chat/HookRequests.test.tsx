import { afterAll, afterEach, expect, spyOn, test } from 'bun:test';
import { act, type ReactNode } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';
import { installDom } from './engine/native/testing/dom';

const dom = installDom();
const { I18nProvider } = await import('@/lib/i18n');
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { SessionStopNotice } = await import('./SessionStopNotice');
const { Conversation } = await import('@/lib/voice/conversation');
const tts = await import('@/hooks/useMessageTTS');
const { useConversationRequests } = await import('@/hooks/useConversationRequests');

const sdk = OpenCode.make({ baseUrl: 'http://sync.test', fetch: () => new Promise<Response>(() => {}) });
const session: Session = {
  id: 'a', projectID: 'project', directory: '/repo', title: 'Chat', cost: 0, time: { created: 1, updated: 20 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
};
const host = document.body.appendChild(document.createElement('div'));
let root: ReturnType<typeof createRoot>;
async function mount(children: ReactNode) {
  root = createRoot(host);
  await act(async () => root.render(
    <SyncProvider sdk={sdk} directory="/repo"><I18nProvider>{children}</I18nProvider></SyncProvider>,
  ));
  return getSyncChildStores().ensureChild('/repo', { bootstrap: false });
}
afterEach(async () => { await act(async () => root.unmount()); });
afterAll(() => dom.restore());

test('Voice announces an unknown hook consent without reading its contents or silencing adjacent questions', async () => {
  const spoken: string[] = [];
  const playback = spyOn(tts, 'usePlayMessageTTS').mockReturnValue(async (_, text) => { spoken.push(text); });
  const conversation = new Conversation({ sessionId: 'a', directory: '/repo' }, {
    start: async () => true, detachStream: () => undefined, stop: async () => {}, subscribeLevel: () => () => {},
  }, () => {});
  spyOn(conversation, 'request').mockImplementation((key, play) => { if (key) play(key); });
  const Voice = () => { useConversationRequests(conversation, 'a'); return null; };
  try {
    const store = await mount(<Voice />);
    await act(async () => store.setState({ session: [session], form: { a: [
      { id: 'approval', sessionID: 'a', title: 'Private request',
        metadata: { kind: 'openchamber.hook-consent', tool: 'shell', readScope: { kind: 'future', target: 'Private target' } },
        fields: [{ type: 'string', key: 'approval', title: 'Private title', description: '~~~text\nPrivate command\n~~~\nPrivate reason',
          options: [{ value: 'no', label: 'Reject' }, { value: 'onaylıyorum', label: 'Allow once' }, { value: 'session-read', label: 'Private scope' }] }] },
      { id: 'question', sessionID: 'a', title: 'Branch', fields: [{ type: 'string', key: 'branch', description: 'Which branch?' }] },
    ] } }));
    expect(spoken.at(-1)).toBe('Approval required\nBranch\nWhich branch?');
  } finally {
    playback.mockRestore();
  }
});

test('rewinding hides the latest Stop result even with an older completed answer visible, and restoring brings it back', async () => {
  const store = await mount(<SessionStopNotice sessionId="a" directory="/repo" />);
  const completed = { ...session, metadata: { openchamberHookStop: { sessionID: 'a', at: 20, count: 1, status: 'ok', unsupported: false } } };
  const model = { agent: 'build', providerID: 'test', modelID: 'test' };
  await act(async () => store.setState({ session: [completed], message: { a: [
    { id: 'msg_1', sessionID: 'a', role: 'assistant', ...model, time: { created: 1, completed: 2 } },
    { id: 'msg_2', sessionID: 'a', role: 'user', time: { created: 3 } },
    { id: 'msg_3', sessionID: 'a', role: 'assistant', ...model, time: { created: 4, completed: 19 } },
  ] } }));
  const notice = () => host.querySelector('[data-stop-notice]');
  expect(notice()).not.toBeNull();
  await act(async () => store.setState({ session: [{ ...completed, revert: { messageID: 'msg_2' } }] }));
  expect(notice()).toBeNull();
  await act(async () => store.setState({ session: [completed] }));
  expect(notice()).not.toBeNull();
});
