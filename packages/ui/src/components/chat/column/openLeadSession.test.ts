import { afterEach, beforeEach, expect, mock, spyOn, test } from 'bun:test';

const { opencodeClient } = await import('@/lib/opencode/client');
const opened: string[] = [];
const { openLeadSession } = await import('./openLeadSession');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useProjectsStore } = await import('@/stores/useProjectsStore');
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
  await openLeadSession({ sessionId: 'ses_child' });
  expect(tabs()).toMatchObject([{ mode: 'chat', dedupeKey: 'session:ses_child', targetDirectory: '/repo/copy', label: 'Search' }]);
  expect(useSessionUIStore.getState().currentSessionId).toBe('ses_lead');
  expect(opened).toEqual([]);
});

test('from a dialog or drawer it closes that and opens as the main chat', async () => {
  list(session('ses_child'));
  const leave = mock(() => {});
  await openLeadSession({ sessionId: 'ses_child' }, leave);
  expect(leave).toHaveBeenCalledTimes(1);
  expect(opened).toEqual(['ses_child']);
  expect(tabs()).toEqual([]);
});

test('a session that moved to another machine takes the path that follows the move', async () => {
  list(session('ses_moved', { openchamber: { movedTo: { machine: 'Mac', nodeId: 'n', sessionId: 'ses_new', directory: '/there', key: 'k', at: 1 } } }));
  await openLeadSession({ sessionId: 'ses_moved' });
  expect(opened).toEqual(['ses_moved']);
});

test('a moved session the list does not know yet takes that path too', async () => {
  const moved = session('ses_far', { openchamber: { movedTo: { machine: 'Mac', nodeId: 'n', sessionId: 'ses_new', directory: '/there', key: 'k', at: 1 } } });
  useGlobalSessionsStore.setState({ hasLoaded: true });
  useProjectsStore.setState({ projects: [{ id: 'p', path: '/repo/copy' }] });
  const read = spyOn(opencodeClient, 'getSessionUnscoped').mockResolvedValue(moved);
  await openLeadSession({ sessionId: 'ses_far' });
  expect(read).toHaveBeenCalled();
  read.mockRestore();
  expect(tabs()).toEqual([]);
  expect(opened).toEqual(['ses_far']);
});
