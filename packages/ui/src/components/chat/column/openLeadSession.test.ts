import { afterEach, beforeEach, expect, mock, test } from 'bun:test';

const opened: string[] = [];
const { openLeadSession } = await import('./openLeadSession');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useUIStore } = await import('@/stores/useUIStore');

const session = (id: string, metadata = {}) => ({ id, projectID: 'p', slug: id, version: '1', cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, title: 'Search', directory: '/repo/copy', metadata, time: { created: 1, updated: 1 } });
const tabs = () => Object.values(useUIStore.getState().contextPanelByDirectory).flatMap((panel) => panel?.tabs ?? []);

beforeEach(() => {
  opened.length = 0;
  useUIStore.setState({ contextPanelByDirectory: {} });
  useSessionUIStore.setState({ currentSessionId: 'ses_lead', currentSessionDirectory: '/repo', setCurrentSession: async (id) => { if (id) opened.push(id); } });
});
afterEach(() => useGlobalSessionsStore.setState({ entityById: new Map() }));

const list = (...sessions: ReturnType<typeof session>[]) => {
  const store = useGlobalSessionsStore.getState();
  for (const item of sessions) store.upsertSession(item);
};

test('beside the chat a session opens as a panel tab and the lead stays open', async () => {
  list(session('ses_child'));
  await openLeadSession('ses_child', null);
  expect(tabs()).toMatchObject([{ mode: 'chat', dedupeKey: 'session:ses_child', targetDirectory: '/repo/copy', label: 'Search' }]);
  expect(useSessionUIStore.getState().currentSessionId).toBe('ses_lead');
  expect(opened).toEqual([]);
});

test('from a dialog or drawer it closes that and opens as the main chat', async () => {
  list(session('ses_child'));
  const leave = mock(() => {});
  await openLeadSession('ses_child', null, leave);
  expect(leave).toHaveBeenCalledTimes(1);
  expect(opened).toEqual(['ses_child']);
  expect(tabs()).toEqual([]);
});

test('a session that moved to another machine takes the path that follows the move', async () => {
  list(session('ses_moved', { openchamber: { movedTo: { machine: 'Mac', nodeId: 'n', sessionId: 'ses_new', directory: '/there', key: 'k', at: 1 } } }));
  await openLeadSession('ses_moved', null);
  expect(opened).toEqual(['ses_moved']);
});
