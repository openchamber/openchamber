import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';
import { I18nProvider } from '@/lib/i18n';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { replaceGlobalSessionStatusById } from '@/sync/global-session-status';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';

// React DOM probes for a DOM when first imported. Give the probe a document,
// then restore the caller's globals.
const importWindow = new Window();
const importGlobals = ['window', 'document'] as const;
const previousImportGlobals = importGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'window', { value: importWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: importWindow.document, configurable: true, writable: true });
const { createRoot } = await import('react-dom/client');
const { SessionGoalRow } = await import('./SessionGoalRow');
for (const [name, descriptor] of previousImportGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}
void importWindow.happyDOM.close();

const directory = '/repo';
const sessionId = 'session-1';
const childId = 'session-child';
const record = (id: string, extra: Partial<Session> = {}): Session => ({
  id, projectID: 'project', directory, title: id, cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated: 1 },
  ...extra,
});
const goalSession = record(sessionId, {
  metadata: { openchamber: { goal: { id: 'goal-1', objective: 'Ship it', status: 'active', tokensUsed: 0, turnsUsed: 1 } } },
});

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const installDom = () => {
  const win = new Window({ url: 'http://localhost' });
  const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    HTMLElement: win.HTMLElement, localStorage: win.localStorage, getComputedStyle: win.getComputedStyle.bind(win),
    requestAnimationFrame: win.requestAnimationFrame.bind(win), cancelAnimationFrame: win.cancelAnimationFrame.bind(win), IS_REACT_ACT_ENVIRONMENT: true };
  for (const name of DOM_GLOBAL_NAMES) Object.defineProperty(globalThis, name, { value: values[name], configurable: true, writable: true });
  const container = document.createElement('div');
  document.body.appendChild(container);
  return { container, restore: () => {
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    void win.happyDOM.close();
  } };
};

describe('SessionGoalRow', () => {
  let root: Root;
  let dom: ReturnType<typeof installDom>;
  // Bootstrap stays pending, so each test owns the directory store's contents.
  const sdk = OpenCode.make({ baseUrl: 'http://goal.test', fetch: () => new Promise<Response>(() => undefined) });
  const running = (ids: readonly string[]) => act(async () => {
    replaceGlobalSessionStatusById(new Map(ids.map((id) => [id, { status: { type: 'busy' }, directory }])));
  });

  beforeEach(async () => {
    dom = installDom();
    root = createRoot(dom.container);
    await act(async () => root.render(
      <SyncProvider sdk={sdk} directory={directory}>
        <I18nProvider>
          <SessionGoalRow sessionId={sessionId} directory={directory} />
        </I18nProvider>
      </SyncProvider>,
    ));
    await act(async () => {
      getSyncChildStores().getChild(directory)?.setState({ session: [goalSession] });
      useGlobalSessionsStore.getState().upsertSessions([goalSession, record(childId, { parentID: sessionId })]);
    });
  });

  afterEach(async () => {
    await running([]);
    await act(async () => root.unmount());
    dom.restore();
  });

  test('an idle session with an active goal says the goal is being evaluated', () => {
    expect(dom.container.textContent).toContain('Evaluating…');
  });

  test('says it waits for subagents while a child session runs, and goes back when the child stops', async () => {
    await running([childId]);
    expect(dom.container.textContent).toContain('Waiting for subagents…');
    expect(dom.container.textContent).not.toContain('Evaluating…');

    await running([]);
    expect(dom.container.textContent).toContain('Evaluating…');
  });

  test('a running session that is not its child leaves the label alone', async () => {
    await running(['session-elsewhere']);
    expect(dom.container.textContent).toContain('Evaluating…');
  });
});
