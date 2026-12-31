import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { act, useEffect } from 'react';
import { createRoot, type Root } from 'react-dom/client';

import { installDom, type TestDom } from '@/components/chat/engine/native/testing/dom';
import type { Session } from '@/lib/opencode/model';

const directory = '/repo';
const PHONE = { width: 375, height: 812 };
const TABLET = { width: 820, height: 1180 };

const session = (id: string, title: string, parentID?: string): Session => ({
  id,
  projectID: 'project',
  directory,
  title,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...(parentID ? { parentID } : null),
});

describe('the way back to the parent chat', () => {
  let dom: TestDom;
  let root: Root;
  let host: HTMLElement;
  let modules: Awaited<ReturnType<typeof load>>;
  let opened: string[];
  let back: (() => void) | null;

  const load = async () => ({
    ...(await import('@/components/chat/engine/native/testing/ParityProviders')),
    ...(await import('./ReturnToParentButton')),
    ...(await import('@/stores/useUIStore')),
    ...(await import('@/stores/useGlobalSessionsStore')),
    ...(await import('@/sync/sync-refs')),
    ...(await import('@/sync/session-ui-store')),
    ...(await import('@/sync/session-select')),
  });
  const ReadyTranscript = ({ id }: { id: string }) => {
    const { retainTranscript, useReadyTranscript } = modules;
    useEffect(() => retainTranscript(id), [id, retainTranscript]);
    useReadyTranscript(id, true);
    return null;
  };

  const render = async (parentTitle: string, { mobile = true, viewport = PHONE, pinned = false, hidden = false, column = 'ses_child', transcripts = [] }: { mobile?: boolean; viewport?: typeof PHONE; pinned?: boolean; hidden?: boolean; column?: string; transcripts?: string[] } = {}) => {
    const { ParityProviders, ReturnToParentButton, useUIStore, getSyncChildStores } = modules;
    dom.window.happyDOM.setViewport(viewport);
    await act(async () => useUIStore.setState({ isMobile: mobile }));
    await act(async () => root.render(
      <ParityProviders sessionId={column} directory={directory}>
        {transcripts.map((id) => <ReadyTranscript key={id} id={id} />)}
        <ReturnToParentButton
          sessionId={column}
          directory={directory}
          pinned={pinned}
          hidden={hidden}
          openSession={(id) => opened.push(id)}
          registerParentSessionBack={(handler) => { back = handler; }}
        />
      </ParityProviders>,
    ));
    await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({
      session: [session('ses_child', 'Child', 'ses_parent'), session('ses_parent', parentTitle)],
    }));
  };
  const button = () => host.querySelector<HTMLButtonElement>('button[aria-label="Return to parent session"]');
  const row = () => host.querySelector<HTMLButtonElement>('button[data-parent-row]');

  beforeEach(async () => {
    dom = installDom();
    modules = await load();
    opened = [];
    back = null;
    host = document.createElement('div');
    document.body.append(host);
    root = createRoot(host);
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    await act(async () => modules.getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: [] }));
    modules.useUIStore.setState({ isMobile: false });
    await dom.restore();
  });

  test('a phone names the parent in a row that opens it, and Android Back does the same', async () => {
    await render('Billing history');

    expect(row()?.textContent).toBe('Billing history');
    expect(row()?.getAttribute('aria-label')).toBe('Return to: Billing history');
    await act(async () => row()?.click());
    back?.();
    expect(opened).toEqual(['ses_parent', 'ses_parent']);
  });

  test('the focus goes to the composer slot when the row that had it leaves', async () => {
    const slot = document.createElement('div');
    slot.dataset.composerSlot = 'floating';
    host.dataset.composerBound = '';
    document.body.append(host);
    await render('Billing history');
    host.append(slot);
    row()?.focus();
    expect(document.activeElement).toBe(row());
    await act(async () => modules.getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: [session('ses_child', 'Child')] }));
    expect(row()).toBeNull();
    expect(document.activeElement).toBe(slot);
  });

  test('a parent without a title keeps the row under a neutral word', async () => {
    await render('  ');
    expect(row()?.textContent).toBe('Parent');
    expect(row()).toBe(button());
  });

  test('until the parent arrives its row is off and Android Back stays free, and a list that failed leaves no row', async () => {
    const { getSyncChildStores, useGlobalSessionsStore } = modules;
    const list = useGlobalSessionsStore.getState();
    try {
      await act(async () => useGlobalSessionsStore.setState({ hasLoaded: false, status: 'loading' }));
      await render('Billing history');
      await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: [session('ses_child', 'Child', 'ses_parent')] }));
      expect(row()?.textContent).toBe('Parent');
      expect(row()?.disabled).toBe(true);
      expect(back).toBeNull();
      await act(async () => useGlobalSessionsStore.setState({ status: 'error' }));
      expect(row()).toBeNull();
    } finally {
      await act(async () => useGlobalSessionsStore.setState({ hasLoaded: list.hasLoaded, status: list.status }));
    }
  });

  describe('while a tap on another chat already shows its transcript', () => {
    const lists = [session('ses_child', 'Child', 'ses_parent'), session('ses_other', 'Other', 'ses_uncle'), session('ses_parent', 'Billing history'), session('ses_uncle', 'Release')];
    const showEarly = async (from: string, to: string) => {
      const { selectSession, useSessionUIStore, useGlobalSessionsStore, getSyncChildStores } = modules;
      await act(async () => {
        useGlobalSessionsStore.setState({ entityById: new Map(lists.map((item) => [item.id, item])) });
        useSessionUIStore.setState({ currentSessionId: from, setCurrentSession: async (id) => useSessionUIStore.setState({ currentSessionId: id }) });
      });
      await render('Billing history', { column: from, transcripts: lists.map(({ id }) => id) });
      await act(async () => getSyncChildStores().ensureChild(directory, { bootstrap: false }).setState({ session: lists }));
      for (const id of [to, from]) await act(async () => useSessionUIStore.setState({ currentSessionId: id }));
      await act(async () => selectSession(to, directory));
    };
    let before: Array<() => void>;
    beforeEach(() => {
      const ui = modules.useSessionUIStore.getState();
      const { entityById } = modules.useGlobalSessionsStore.getState();
      before = [() => modules.useSessionUIStore.setState({ currentSessionId: ui.currentSessionId, setCurrentSession: ui.setCurrentSession }), () => modules.useGlobalSessionsStore.setState({ entityById })];
    });
    afterEach(async () => {
      modules.selectSession(modules.useSessionUIStore.getState().currentSessionId ?? '', null);
      await act(async () => before.forEach((restore) => restore()));
    });

    test('the row and Android Back belong to the chat on screen', async () => {
      await showEarly('ses_child', 'ses_other');
      expect(row()?.textContent).toBe('Release');
      await act(async () => row()?.click());
      back?.();
      expect(opened).toEqual(['ses_uncle', 'ses_uncle']);
    });

    test('the row comes with a child and leaves with its parent', async () => {
      await showEarly('ses_parent', 'ses_child');
      expect(row()?.textContent).toBe('Billing history');
      await showEarly('ses_child', 'ses_parent');
      expect(row()).toBeNull();
      expect(back).toBeNull();
    });
  });

  for (const { name, options } of [
    { name: 'a desktop window', options: { mobile: false, viewport: TABLET } },
    { name: 'a tablet', options: { viewport: TABLET } },
    { name: 'a side panel on a phone', options: { pinned: true } },
  ]) {
    test(`${name} keeps the floating button`, async () => {
      await render('Billing history', options);
      expect(row()).toBeNull();
      expect(button()?.textContent).toBe('Parent');
      back?.();
      expect(opened).toEqual(['ses_parent']);
    });
  }

  test('where the parent is already on screen there is neither a way back nor a Back handler', async () => {
    await render('Billing history', { pinned: true, hidden: true });
    expect(button()).toBeNull();
    expect(back).toBeNull();
  });
});
