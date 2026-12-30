import { afterEach, beforeEach, describe, expect, jest, spyOn, test } from 'bun:test';
import { Window } from 'happy-dom';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { toast } from '@/components/ui';
import { Toaster } from '@/components/ui/sonner';
import type { Session } from '@/lib/opencode/model';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { usePendingSessionRemovalStore } from '@/sync/session-optimistic-edits';
import { useSessionUIStore, type SessionUIState } from '@/sync/session-ui-store';
import { deleteSessionsAfterUndo } from './sessionSubtreeActions';

const session = (id: string): Session => ({
  id,
  projectID: 'project',
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  directory: '/workspace',
  time: { created: 1, updated: 1 },
});

const GLOBALS = [
  'window', 'document', 'navigator', 'HTMLElement', 'Element', 'Node', 'MutationObserver', 'CustomEvent',
  'getComputedStyle', 'requestAnimationFrame', 'cancelAnimationFrame', 'IS_REACT_ACT_ENVIRONMENT',
] as const;

describe('the Undo window of a session delete', () => {
  const originalUI = useSessionUIStore.getState();
  const previous = new Map(GLOBALS.map((key) => [key, Object.getOwnPropertyDescriptor(globalThis, key)]));
  let browser: Window;
  let root: Root;
  let request: ReturnType<typeof spyOn>;
  let sent: string[][] = [];
  let opened: Array<string | null> = [];

  const remove: SessionUIState['deleteSessions'] = async (ids) => {
    sent.push(ids);
    return { deletedIds: ids, failedIds: [] };
  };
  const startDelete = (id: string, send = remove) => deleteSessionsAfterUndo({ ids: [id], message: `Deleted ${id}`, remove: send }, (key) => key);
  const advance = (ms: number) => act(async () => { jest.advanceTimersByTime(ms); });
  const toastOf = (text: string) => [...document.querySelectorAll<HTMLElement>('[data-sonner-toast]')]
    .find((element) => element.textContent?.includes(text));
  const undoOf = (id: string) => toastOf(`Deleted ${id}`)?.querySelector<HTMLElement>('[data-action]');
  const hidden = () => [...usePendingSessionRemovalStore.getState().ids];
  const switchTo = (key: string) => act(async () => switchRuntimeEndpoint({ apiBaseUrl: `http://${key}.test`, runtimeKey: key }));

  beforeEach(async () => {
    jest.useFakeTimers();
    browser = new Window({ url: 'http://localhost' });
    const values = {
      window: browser, document: browser.document, navigator: browser.navigator, HTMLElement: browser.HTMLElement,
      Element: browser.Element, Node: browser.Node, MutationObserver: browser.MutationObserver, CustomEvent: browser.CustomEvent,
      getComputedStyle: browser.getComputedStyle.bind(browser),
      requestAnimationFrame: (run: FrameRequestCallback) => { run(0); return 0; },
      cancelAnimationFrame: () => {},
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const key of GLOBALS) Object.defineProperty(globalThis, key, { value: values[key], configurable: true, writable: true });
    request = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json({}, { status: 404 }));
    sent = [];
    opened = [];
    await switchTo('a');
    useGlobalSessionsStore.getState().upsertSessions([session('first'), session('second')]);
    useSessionUIStore.setState({
      currentSessionId: 'first',
      setCurrentSession: (id) => {
        opened.push(id);
        useSessionUIStore.setState({ currentSessionId: id });
      },
    });
    root = createRoot(document.body.appendChild(document.createElement('div')));
    await act(async () => root.render(<Toaster />));
  });

  afterEach(async () => {
    toast.dismiss();
    await advance(6000);
    await act(async () => root.unmount());
    useSessionUIStore.setState({ currentSessionId: originalUI.currentSessionId, setCurrentSession: originalUI.setCurrentSession });
    request.mockRestore();
    jest.useRealTimers();
    await browser.happyDOM.close();
    for (const [key, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, key, descriptor);
      else Reflect.deleteProperty(globalThis, key);
    }
  });

  test('keeps the first Undo in reach under a newer delete and ordinary toasts, and it saves the first session', async () => {
    const first = startDelete('first');
    await advance(1000);
    const second = startDelete('second');
    await act(async () => {
      for (const text of ['Copied', 'Saved', 'Renamed']) toast.success(text);
    });
    await advance(3500);

    // Sonner fades the actions of folded toasts and drops the fourth one, unless told otherwise.
    expect(toastOf('Deleted first')?.dataset.visible).toBe('true');
    expect(toastOf('Deleted first')?.dataset.expanded).toBe('true');
    await act(async () => undoOf('first')?.click());
    await advance(5000);

    expect(await first).toBeNull();
    expect(await second).toEqual({ deletedIds: ['second'], failedIds: [] });
    expect(sent).toEqual([['second']]);
    expect(opened).toEqual([null, 'first']);
  });

  test('folds ordinary toasts again once no delete waits', async () => {
    const outcome = startDelete('first');
    await advance(5000);
    await outcome;
    await advance(1000);
    await act(async () => { toast.success('Copied', { duration: 60000 }); toast.success('Saved', { duration: 60000 }); });
    await advance(100);

    expect(toastOf('Copied')?.dataset.expanded).toBe('false');
  });

  test('leaving the server cancels the delete for good, even after coming back', async () => {
    const outcome = startDelete('first');
    await advance(1000);
    const staleUndo = undoOf('first');
    await switchTo('b');

    expect(await outcome).toBeNull();
    expect(hidden()).toEqual([]);
    await switchTo('a');
    await act(async () => staleUndo?.click());
    await advance(10000);

    expect(sent).toEqual([]);
    expect(opened).toEqual([null]);
    expect(toastOf('Deleted first')).toBeUndefined();
    const again = startDelete('first');
    await advance(5000);
    expect(await again).toEqual({ deletedIds: ['first'], failedIds: [] });
  });

  test('refreshing the same connection keeps the delete waiting', async () => {
    const outcome = startDelete('first');
    await switchTo('a');
    expect(hidden()).toEqual(['first']);
    await advance(5000);

    expect(await outcome).toEqual({ deletedIds: ['first'], failedIds: [] });
  });

  test('a refusal that arrives after leaving and coming back does not reopen the session', async () => {
    let refuse = () => {};
    const outcome = startDelete('first', (ids) => new Promise((resolve) => {
      refuse = () => resolve({ deletedIds: [], failedIds: ids });
    }));
    await advance(5000);
    await switchTo('b');
    await switchTo('a');
    refuse();

    expect(await outcome).toEqual({ deletedIds: [], failedIds: ['first'] });
    expect(opened).toEqual([null]);
    expect(hidden()).toEqual([]);
  });
});
