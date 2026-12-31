import { afterAll, afterEach, beforeEach, expect, jest, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';

const dom = new Window({ url: 'http://localhost' });
const originals = new Map<string, PropertyDescriptor | undefined>();
for (const [key, value] of Object.entries({
  window: dom,
  document: dom.document,
  navigator: dom.navigator,
  localStorage: dom.localStorage,
  HTMLElement: dom.HTMLElement,
  Element: dom.Element,
  Node: dom.Node,
  MutationObserver: dom.MutationObserver,
  Event: dom.Event,
  CustomEvent: dom.CustomEvent,
  getComputedStyle: dom.getComputedStyle.bind(dom),
  requestAnimationFrame: dom.requestAnimationFrame.bind(dom),
  cancelAnimationFrame: dom.cancelAnimationFrame.bind(dom),
  IS_REACT_ACT_ENVIRONMENT: true,
})) {
  originals.set(key, Object.getOwnPropertyDescriptor(globalThis, key));
  Object.defineProperty(globalThis, key, { configurable: true, writable: true, value });
}

const { createRoot } = await import('react-dom/client');
const { toast } = await import('@/components/ui');
const { I18nProvider } = await import('@/lib/i18n');
const { useGlobalSessionsStore } = await import('@/stores/useGlobalSessionsStore');
const { useSessionUIStore } = await import('@/sync/session-ui-store');
const { useHeaderSessionDelete } = await import('./useHeaderSessionDelete');

const initialSessions = useGlobalSessionsStore.getState();
const initialUI = useSessionUIStore.getState();
let toasts: unknown[] = [];
const success = spyOn(toast, 'success').mockImplementation((message) => {
  toasts.push(message);
  return 'toast';
});

const session = (id: string, parentID?: string): Session => ({
  id,
  parentID,
  title: id,
  directory: '/workspace',
  projectID: 'project',
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

let root: Root;
let deleted: string[];

function Header({ currentSessionId }: { currentSessionId: string }) {
  const { requestDelete, dialog } = useHeaderSessionDelete(currentSessionId);
  return <><button id="ask" onClick={() => void requestDelete('lead')} />{dialog}</>;
}

const render = (currentSessionId: string) => act(async () => {
  root.render(<I18nProvider><Header currentSessionId={currentSessionId} /></I18nProvider>);
});

const askToDeleteLead = async (sessions: Session[]) => {
  for (const entry of sessions) useGlobalSessionsStore.getState().upsertSession(entry);
  await render('lead');
  await act(async () => { document.querySelector<HTMLButtonElement>('#ask')?.click(); });
};

beforeEach(() => {
  const host = document.createElement('div');
  document.body.append(host);
  root = createRoot(host);
  deleted = [];
  toasts = [];
  useSessionUIStore.setState({
    deleteSessions: async (ids) => {
      deleted.push(...ids);
      return { deletedIds: ids, failedIds: [] };
    },
  });
});

afterEach(async () => {
  jest.useRealTimers();
  await act(async () => root.unmount());
  document.body.replaceChildren();
  useGlobalSessionsStore.setState(initialSessions, true);
  useSessionUIStore.setState(initialUI, true);
});

afterAll(async () => {
  success.mockRestore();
  await dom.happyDOM.close();
  for (const [key, descriptor] of originals) {
    if (descriptor) Object.defineProperty(globalThis, key, descriptor);
    else Reflect.deleteProperty(globalThis, key);
  }
});

test('the dialog and the toast count the sub-sessions that are deleted with the session', async () => {
  await askToDeleteLead([session('lead'), session('child', 'lead'), session('grandchild', 'child'), session('other')]);

  expect(document.body.textContent).toContain('"lead" and its 2 sub-tasks will be permanently deleted.');

  jest.useFakeTimers();
  const confirm = [...document.querySelectorAll('button')].find((button) => button.textContent === 'Delete');
  await act(async () => { confirm?.click(); });
  expect(toasts).toEqual(['Deleted 3 sessions']);
  expect(deleted).toEqual([]);

  await act(async () => { jest.advanceTimersByTime(5_000); });
  expect([...deleted].sort()).toEqual(['child', 'grandchild', 'lead']);
});

test('a session without sub-sessions is named alone', async () => {
  await askToDeleteLead([session('lead'), session('other')]);

  expect(document.body.textContent).toContain('"lead" will be permanently deleted.');
});

test('switching to another session closes the question', async () => {
  await askToDeleteLead([session('lead'), session('other')]);
  await render('other');

  expect(document.body.textContent).not.toContain('will be permanently deleted');
});
