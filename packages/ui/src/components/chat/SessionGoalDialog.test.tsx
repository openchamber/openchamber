import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import React, { act } from 'react';
import type { Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import { OpenCode } from '@opencode/client';
import type { Session } from '@/lib/opencode/model';
import { I18nProvider } from '@/lib/i18n';
import { SyncProvider } from '@/sync/sync-context';
import { getSyncChildStores } from '@/sync/sync-refs';

// React DOM and the Base UI dialog probe for a DOM when first imported; without
// one the dialog never mounts its popup. Give the probe a document, then
// restore the caller's globals.
const importWindow = new Window();
const importGlobals = ['window', 'document'] as const;
const previousImportGlobals = importGlobals.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
Object.defineProperty(globalThis, 'window', { value: importWindow, configurable: true, writable: true });
Object.defineProperty(globalThis, 'document', { value: importWindow.document, configurable: true, writable: true });
const { createRoot } = await import('react-dom/client');
const { SessionGoalDialog } = await import('./SessionGoalDialog');
for (const [name, descriptor] of previousImportGlobals) {
  if (descriptor) Object.defineProperty(globalThis, name, descriptor);
  else Reflect.deleteProperty(globalThis, name);
}
void importWindow.happyDOM.close();

const directory = '/repo';
const sessionId = 'session-1';
// A streamed step replaces the session record; an active goal's usage moves
// with it.
const session = (updated: number, turnsUsed: number): Session => ({
  id: sessionId, projectID: 'project', directory, title: 'test', cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 0, updated },
  metadata: { openchamber: { goal: { id: 'goal-1', objective: 'Ship it', status: 'active', tokensUsed: updated * 100, turnsUsed } } },
});

const DOM_GLOBAL_NAMES = ['window', 'document', 'navigator', 'Node', 'Element', 'HTMLElement', 'Event', 'CustomEvent', 'localStorage', 'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT'] as const;
const installDom = () => {
  const win = new Window({ url: 'http://localhost' });
  const previous = DOM_GLOBAL_NAMES.map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)] as const);
  const values = { window: win, document: win.document, navigator: win.navigator, Node: win.Node, Element: win.Element,
    HTMLElement: win.HTMLElement, Event: win.Event, CustomEvent: win.CustomEvent, localStorage: win.localStorage, getComputedStyle: win.getComputedStyle.bind(win),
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

describe('SessionGoalDialog', () => {
  let root: Root;
  let dom: ReturnType<typeof installDom>;
  let renders = 0;
  // Bootstrap stays pending, so each test owns the directory store's contents.
  const sdk = OpenCode.make({ baseUrl: 'http://goal.test', fetch: () => new Promise<Response>(() => undefined) });
  const store = () => {
    const result = getSyncChildStores().getChild(directory);
    if (!result) throw new Error('Expected mounted directory store');
    return result;
  };
  const stage = (record: Session) => act(async () => {
    store().setState({ session: [record] });
  });
  const render = (open: boolean, onOpenChange: (open: boolean) => void = () => undefined) => act(async () => root.render(
    <SyncProvider sdk={sdk} directory={directory}>
      <I18nProvider>
        <React.Profiler id="goal-dialog" onRender={() => { renders += 1; }}>
          <SessionGoalDialog open={open} onOpenChange={onOpenChange} sessionId={sessionId} directory={directory} />
        </React.Profiler>
      </I18nProvider>
    </SyncProvider>,
  ));

  beforeEach(() => {
    renders = 0;
    dom = installDom();
    root = createRoot(dom.container);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    dom.restore();
  });

  test('a closed dialog does not re-render while the session streams', async () => {
    await render(false);
    await stage(session(1, 1));
    const settled = renders;

    await stage(session(2, 1));
    await stage(session(3, 2));
    await stage(session(4, 3));

    expect(renders).toBe(settled);
    expect(document.body.textContent).not.toContain('Session Goal');
  });

  test('an open dialog shows the goal and follows its live usage', async () => {
    await render(false);
    await stage(session(1, 3));
    await render(true);

    expect(document.body.textContent).toContain('Session Goal');
    expect(document.body.textContent).toContain('3 continuations');

    await stage(session(2, 4));

    expect(document.body.textContent).toContain('4 continuations');
  });

  test('a goal another client starts while the dialog is open replaces the old goal in the form', async () => {
    await render(false);
    await stage(session(1, 3));
    await render(true);
    expect(document.querySelector('textarea')?.value).toBe('Ship it');

    await stage({ ...session(2, 0), metadata: { openchamber: { goal: { id: 'goal-2', objective: 'Their goal', status: 'active', tokensUsed: 0, turnsUsed: 0 } } } });

    expect(document.querySelector('textarea')?.value).toBe('Their goal');
  });

  // A save refused by the first server shows its error there, also after a
  // switch away and back, and on no other server. It never closes the dialog of
  // a visit that has passed.
  const refusals = {
    'to another server': 'a save refused after a switch to another server shows nothing and does not close',
    'away and back': 'a save refused after a switch away and back shows its error and does not close',
    'without a switch': 'a save refused without a switch shows its error and does not close',
  } as const;
  for (const route of ['to another server', 'away and back', 'without a switch'] as const) {
    test(refusals[route], async () => {
      const { toast } = await import('@/components/ui');
      const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
      const homeKey = getRuntimeKey();
      const shown = spyOn(toast, 'error');
      const closes: boolean[] = [];
      let refuse: () => void = () => {};
      const refused = new Promise<void>((resolve) => { refuse = resolve; });
      let asked: () => void = () => {};
      const asking = new Promise<void>((resolve) => { asked = resolve; });
      const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async (input, init) => {
        const url = new URL(input instanceof Request ? input.url : String(input), 'http://localhost');
        if (url.pathname === `/api/goals/objective/${sessionId}` && init?.method === 'PUT') {
          asked();
          await refused;
          return Response.json({ error: 'goal changed' }, { status: 409 });
        }
        return new Response(null, { status: 404 });
      });
      try {
        await render(false, (open) => { closes.push(open); });
        await stage(session(1, 3));
        await render(true, (open) => { closes.push(open); });
        const field = document.querySelector('textarea');
        await act(async () => {
          Object.getOwnPropertyDescriptor(window.HTMLTextAreaElement.prototype, 'value')?.set?.call(field, 'Ship it twice');
          field?.dispatchEvent(new Event('input', { bubbles: true }));
        });
        const save = () => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Save goal');
        await act(async () => { save()?.click(); });
        await asking;
        if (route !== 'without a switch') switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-dialog-other', clientToken: null });
        if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
        await act(async () => { refuse(); });
        for (const deadline = performance.now() + 5000; save()?.disabled !== false && performance.now() < deadline;) {
          await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
        }
        expect({ toasts: shown.mock.calls.length, closes }).toEqual({ toasts: route === 'to another server' ? 0 : 1, closes: [] });
      } finally {
        refuse();
        fetchSpy.mockRestore();
        shown.mockRestore();
        switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      }
    });
  }

  // Removing a goal stays with its visit: refused after a switch away and back,
  // it shows nothing and does not close.
  test('a removal refused after a switch away and back shows nothing and does not close', async () => {
    const { toast } = await import('@/components/ui');
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    const shown = spyOn(toast, 'error');
    const closes: boolean[] = [];
    let refuse: () => void = () => {};
    const refused = new Promise<void>((resolve) => { refuse = resolve; });
    let asked: () => void = () => {};
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    const { opencodeClient } = await import('@/lib/opencode/client');
    const read = spyOn(opencodeClient, 'getSession').mockImplementation(async () => {
      asked();
      await refused;
      return session(1, 3);
    });
    const fetchSpy = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({ error: 'metadata store unavailable' }, { status: 500 }));
    try {
      await render(false, (open) => { closes.push(open); });
      await stage(session(1, 3));
      await render(true, (open) => { closes.push(open); });
      const remove = () => [...document.querySelectorAll('button')].find((button) => button.textContent?.trim() === 'Remove goal');
      await act(async () => { remove()?.click(); });
      await asking;
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-dialog-other', clientToken: null });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      await act(async () => { refuse(); });
      for (const deadline = performance.now() + 5000; remove()?.disabled !== false && performance.now() < deadline;) {
        await act(async () => { await new Promise((resolve) => requestAnimationFrame(resolve)); });
      }
      expect({ toasts: shown.mock.calls.length, closes }).toEqual({ toasts: 0, closes: [] });
    } finally {
      refuse();
      read.mockRestore();
      fetchSpy.mockRestore();
      shown.mockRestore();
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });
});
