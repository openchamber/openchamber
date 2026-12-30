import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import React, { act } from 'react';
import { createRoot, type Root } from 'react-dom/client';
import { Window } from 'happy-dom';
import type { Session } from '@/lib/opencode/model';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { useParentSessionBack } from '@/hooks/useParentSessionBack';
import { ChildStoreManager } from './child-store';
import { useParentSession } from './live-session-hooks';
import { SessionMessageLoader } from './session-message-loader';
import { setSyncRefs } from './sync-refs';
import { SyncRuntimeContext, type OpenCodeClient, type SyncRuntime } from './sync-runtime-context';

const session = (id: string, directory: string, parentID?: string, title = id): Session => {
  const record: Session = {
    id,
    projectID: 'proj-api',
    directory,
    title,
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  if (parentID) record.parentID = parentID;
  return record;
};

type CapturedParent = {
  observed: Session | null;
  triggerBack?: (() => void) | null;
};

describe('useParentSession', () => {
  let dom: Window;
  let root: Root;
  let runtime: SyncRuntime;
  const originals = new Map<string, PropertyDescriptor | undefined>();

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost' });
    const globals = {
      window: dom,
      document: dom.document,
      navigator: dom.navigator,
      Node: dom.Node,
      Element: dom.Element,
      HTMLElement: dom.HTMLElement,
      Event: dom.Event,
      CustomEvent: dom.CustomEvent,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    for (const [name, value] of Object.entries(globals)) {
      originals.set(name, Object.getOwnPropertyDescriptor(globalThis, name));
      Object.defineProperty(globalThis, name, { configurable: true, writable: true, value });
    }
    const container = document.createElement('div');
    document.body.append(container);
    root = createRoot(container);

    const childStores = new ChildStoreManager();
    // SAFETY: the hook reads only childStores and useGlobalSessionsStore; the SDK is never called.
    const sdk = {} as OpenCodeClient;
    setSyncRefs(sdk, childStores, '/wt/feature');
    runtime = {
      runtimeKey: 'server-test',
      sdk,
      childStores,
      messageLoader: new SessionMessageLoader(childStores, {
        sdk: { getSessionMessages: async () => ({ items: [], cursor: {} }) },
        runtimeKey: 'server-test',
      }),
      currentDirectory: { get: () => '/wt/feature', subscribe: () => () => undefined },
    };
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
  });

  afterEach(async () => {
    await act(async () => root.unmount());
    useGlobalSessionsStore.getState().resetForRuntimeSwitch();
    for (const [name, descriptor] of originals) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
    originals.clear();
    void dom.happyDOM.close();
  });

  test('resolves a cross-worktree parent from the global sessions store when the parent directory is unbootstrapped, and prefers live updates once mounted', async () => {
    const lead = session('ses_lead', '/repo', undefined, 'Billing lead');
    const child = session('ses_child', '/wt/feature', lead.id, 'Billing worker');

    useGlobalSessionsStore.getState().applySnapshot([lead, child], []);

    const captured: CapturedParent = {
      observed: null,
      triggerBack: null,
    };
    const opened: Array<{ id: string; directory: string | null }> = [];

    const Probe = () => {
      const parent = useParentSession(child.id, '/wt/feature');
      captured.observed = parent;
      captured.triggerBack = useParentSessionBack(parent, false, (id, directory) => {
        opened.push({ id, directory });
      });
      return null;
    };

    await act(async () => {
      root.render(
        <SyncRuntimeContext.Provider value={runtime}>
          <Probe />
        </SyncRuntimeContext.Provider>,
      );
    });

    // Neither the child's nor the parent's directory store is mounted yet.
    expect(captured.observed?.id).toBe(lead.id);
    expect(captured.observed?.title).toBe('Billing lead');
    captured.triggerBack?.();
    expect(opened).toEqual([{ id: lead.id, directory: '/repo' }]);

    // Child directory bootstraps, parent directory stays unbootstrapped.
    await act(async () => {
      runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });
    });
    expect(captured.observed?.id).toBe(lead.id);

    // Parent directory later mounts with a renamed live record; live wins over global.
    const renamedLead = { ...lead, title: 'Renamed lead', time: { created: 1, updated: 2 } };
    await act(async () => {
      runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({ session: [renamedLead] });
    });
    expect(captured.observed?.title).toBe('Renamed lead');

    // Taking over the child clears parentID in its live store immediately, even if the global copy lags.
    await act(async () => {
      const takenOver: Session = { ...child };
      delete takenOver.parentID;
      runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [takenOver] });
    });
    expect(captured.observed).toBeNull();
  });

  test('returns null once a parent is marked deleted in its live store', async () => {
    const lead = session('ses_lead', '/repo', undefined, 'Lead');
    const child = session('ses_child', '/wt/feature', lead.id, 'Child');
    useGlobalSessionsStore.getState().applySnapshot([lead, child], []);
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });

    const captured: CapturedParent = { observed: null };
    const Probe = () => {
      captured.observed = useParentSession(child.id, '/wt/feature');
      return null;
    };

    await act(async () => {
      root.render(
        <SyncRuntimeContext.Provider value={runtime}>
          <Probe />
        </SyncRuntimeContext.Provider>,
      );
    });
    expect(captured.observed?.id).toBe(lead.id);

    await act(async () => {
      runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({
        session: [],
        sessionDeletedRevision: { [lead.id]: 1 },
      });
    });
    expect(captured.observed).toBeNull();
  });

  test('keeps a moved parent reachable when its previous directory store records a deletion tombstone', async () => {
    const movedLead = session('ses_lead', '/wt/moved', undefined, 'Moved lead');
    const child = session('ses_child', '/wt/feature', movedLead.id, 'Child');
    useGlobalSessionsStore.getState().applySnapshot([movedLead, child], []);
    runtime.childStores.ensureChild('/wt/feature', { bootstrap: false }).setState({ session: [child] });
    // Previous directory still holds the move tombstone while `/wt/moved` is evicted.
    runtime.childStores.ensureChild('/repo', { bootstrap: false }).setState({
      session: [],
      sessionDeletedRevision: { [movedLead.id]: 1 },
    });

    const captured: CapturedParent = { observed: null };
    const Probe = () => {
      captured.observed = useParentSession(child.id, '/wt/feature');
      return null;
    };

    await act(async () => {
      root.render(
        <SyncRuntimeContext.Provider value={runtime}>
          <Probe />
        </SyncRuntimeContext.Provider>,
      );
    });
    expect(captured.observed?.id).toBe(movedLead.id);
  });
});
