import { afterAll, expect, test } from 'bun:test';
import { act } from 'react';
import { createRoot } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

const dom = installDom(() => new Promise<Response>(() => {}));
class TestHighlight extends Set<Range> {
  priority = 0;
  constructor(...ranges: Range[]) { super(ranges); }
}
const highlights = new Map<string, TestHighlight>();
Object.assign(window, { Highlight: TestHighlight });
Object.assign(globalThis, { Highlight: TestHighlight, CSS: { highlights, escape: (value: string) => value } });

const { KeepAlive } = await import('@/components/ui/KeepAlive');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { selectSession } = await import('@/sync/session-select');
const { SyncProvider } = await import('@/sync/sync-context');
const { getSyncChildStores } = await import('@/sync/sync-refs');
const { ChatColumnSessionContext } = await import('../chatColumnSession');
const { RetainedTranscriptBox } = await import('./RetainedTranscriptBox');
afterAll(() => dom.restore());

const session = (id: string, replies = ['Yes']): Session => ({
  id, projectID: 'project', directory: '/repo', title: id, cost: 0, time: { created: 1, updated: 1 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: { openchamber: { assist: { recap: '', replies, quote: `Ship ${id}?`, forMessageID: `msg_${id}`, generatedAt: 9 } } },
});
const sdk = OpenCode.make({ baseUrl: 'http://question.test', fetch: () => new Promise<Response>(() => undefined) });
const marked = () => [...(highlights.get('oc-chat-question') ?? [])].map((range) => range.toString());

for (const { name, replies, expected } of [
  { name: 'with a suggested reply', replies: ['Yes'], expected: ['Ship a?'] },
  { name: 'without suggestions', replies: [], expected: [] },
  { name: 'with only whitespace', replies: ['  '], expected: [] },
]) test(`early chat question highlight ${name}`, async () => {
  const setCurrentSession = useSessionUIStore.getState().setCurrentSession;
  useSessionUIStore.setState({ setCurrentSession: async (id) => { useSessionUIStore.setState({ currentSessionId: id }); } });
  const sessions = [session('a', replies), session('b')];
  useGlobalSessionsStore.setState({ entityById: new Map(sessions.map(item => [item.id, item])) });
  const root = createRoot(document.body.appendChild(document.createElement('div')));
  const column = (id: string) => act(async () => root.render(
    <SyncProvider sdk={sdk} directory="/repo"><ChatColumnSessionContext.Provider value={{ sessionId: id, directory: '/repo' }}>
      <KeepAlive cacheKey={id} capacity={4} retention={RetainedTranscriptBox}>
        <div data-message-id={`msg_${id}`}><div data-chat-quote-root=""><p>Done. Ship {id}?</p></div></div>
      </KeepAlive>
    </ChatColumnSessionContext.Provider></SyncProvider>,
  ));
  const open = (currentSessionId: string | null) => act(async () => useSessionUIStore.setState({ currentSessionId }));
  await open('a');
  await column('a');
  await act(async () => getSyncChildStores().getChild('/repo')?.setState({ session: sessions }));
  await open('b');
  await column('b');
  expect(marked()).toEqual([]);
  await act(async () => selectSession('a', '/repo'));
  expect(marked()).toEqual(expected);
  await open('a');
  await column('a');
  expect(marked()).toEqual([]);
  await act(async () => root.unmount());
  await open(null);
  useSessionUIStore.setState({ setCurrentSession });
});
