import { afterAll, afterEach, beforeEach, expect, test } from 'bun:test';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { OpenCode } from '@opencode/client';
import { installDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

const dom = installDom(() => new Promise<Response>(() => {}));
const { I18nProvider } = await import('@/lib/i18n');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { retainTranscript, selectSession, useReadyTranscript } = await import('@/sync/session-select');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { SyncProvider } = await import('@/sync/sync-context');
const { ChatColumnSessionContext } = await import('../chatColumnSession');
const { useUIStore } = await import('@/stores/useUIStore');
const { useWorkflowRunsStore } = await import('@/lib/workflows/store');
const { ShownLeadStrip } = await import('./LeadDigestRow');

const IDS = ['ordinary', 'lead', 'busy-lead'];
const questions = [{ id: 'q', title: 'Which one?', at: 1 }];
const session = (id: string): Session => ({
  id, projectID: 'project', directory: '/repo', title: id, cost: 0, time: { created: 1, updated: 1 },
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  metadata: id === 'ordinary' ? {} : { openchamber: { lead: { at: 1, digest: { questions: id === 'lead' ? [] : questions, news: [], suggestions: [], updatedAt: 1 } } } },
});
const sdk = OpenCode.make({ baseUrl: 'http://strip.test', fetch: () => new Promise<Response>(() => undefined) });

function Transcript({ id }: { id: string }) {
  useEffect(() => retainTranscript(id), [id]);
  useReadyTranscript(id, true);
  return null;
}

let host: HTMLDivElement;
let root: Root;
useSessionUIStore.setState({ setCurrentSession: async (id) => { useSessionUIStore.setState({ currentSessionId: id }); } });
const open = (id: string) => act(async () => {
  useSessionUIStore.setState({ currentSessionId: id });
  root.render(
    <SyncProvider sdk={sdk} directory="/repo"><I18nProvider><ChatColumnSessionContext.Provider value={{ sessionId: id, directory: '/repo' }}>
      {IDS.map((retained) => <Transcript key={retained} id={retained} />)}
      <ShownLeadStrip directory="/repo" compact={false} visible />
    </ChatColumnSessionContext.Provider></I18nProvider></SyncProvider>,
  );
});
const press = (id: string) => act(async () => selectSession(id, '/repo'));
const strip = () => host.querySelector('[data-chat-strip]');
const waiting = () => strip()?.querySelector('[data-lead-digest] [aria-hidden="true"]')?.textContent;

beforeEach(async () => {
  host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  useGlobalSessionsStore.setState({ entityById: new Map(IDS.map((id) => [id, session(id)])) });
  for (const id of IDS) await open(id);
});
afterEach(async () => {
  await act(async () => root.unmount());
  host.remove();
  selectSession(useSessionUIStore.getState().currentSessionId ?? '', null);
  await act(async () => useSessionUIStore.setState({ currentSessionId: null }));
});
afterAll(() => dom.restore());

test('the strip comes with the pressed lead and stays the same when the column opens', async () => {
  await open('ordinary');
  expect(strip()).toBeNull();
  await press('lead');
  const shown = strip();
  expect(shown).not.toBeNull();
  await open('lead');
  expect(strip()).toBe(shown);
});

test('the strip leaves with the lead when an ordinary session is pressed', async () => {
  await open('lead');
  expect(strip()).not.toBeNull();
  await press('ordinary');
  expect(strip()).toBeNull();
});

test('the badge belongs to the pressed lead', async () => {
  await open('lead');
  expect(waiting()).toBeUndefined();
  await press('busy-lead');
  expect(waiting()).toBe('1');
});

test('a workflow waiting for approval counts with the questions, and one that runs does not', async () => {
  const run = (id: string, state: 'awaiting-approval' | 'running') => ({
    id, parentSessionId: 'busy-lead', directory: '/repo', name: id, description: '', state, attempt: 1, createdAt: 1, currentPhase: null, phases: [], agents: [], steps: [], questions: [], logs: [],
  });
  const before = { ui: useUIStore.getState(), runs: useWorkflowRunsStore.getState() };
  await act(async () => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    useWorkflowRunsStore.setState({ bySession: { 'busy-lead': { status: 'ready', runs: [run('asks', 'awaiting-approval'), run('runs', 'running')] } } });
  });
  await open('busy-lead');
  expect(waiting()).toBe('2');
  await act(async () => {
    useUIStore.setState(before.ui);
    useWorkflowRunsStore.setState(before.runs);
  });
});
