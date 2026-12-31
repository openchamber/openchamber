import React, { act } from 'react';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { Window } from 'happy-dom';

const PROJECT = { id: 'project', path: '/repo' };
const MACHINE = 'f0f00f5875a1';
const CHECKOUT = `/nodes/${MACHINE}/srv/checkout`;

describe('useDraftTarget on another machine', () => {
  let dom: Window;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    dom = new Window({ url: 'http://localhost/' });
    Object.assign(globalThis, {
      window: dom,
      document: dom.document, Event: dom.Event, CustomEvent: dom.CustomEvent,
      navigator: dom.navigator,
      localStorage: dom.localStorage,
      IS_REACT_ACT_ENVIRONMENT: true,
    });
    // Store modules probe the server on import; nothing here needs an answer.
    globalThis.fetch = Object.assign(async () => new Response(null, { status: 503 }), originalFetch);
  });

  afterEach(() => {
    globalThis.fetch = originalFetch;
    dom.close();
  });

  test('names the machine checkout by its branch, and by its folder until the branch is known', async () => {
    const { createRoot } = await import('react-dom/client');
    const { I18nProvider } = await import('@/lib/i18n');
    const { RuntimeAPIContext } = await import('@/contexts/runtimeAPIContext');
    const { createWebAPIs } = await import('../../../../../../browser/src/api/index');
    const { useProjectsStore } = await import('@/stores/useProjectsStore');
    const { useSessionUIStore } = await import('@/sync/session-ui-store');
    const { useGitStore } = await import('@/stores/useGitStore');
    const { parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
    const { useDraftTarget } = await import('../useDraftTarget');

    useProjectsStore.setState({ projects: [PROJECT], activeProjectId: PROJECT.id });
    useSessionUIStore.setState({
      availableWorktreesByProject: new Map(),
      newSessionDraft: {
        draftId: 1,
        open: true,
        selectedProjectId: PROJECT.id,
        directoryOverride: CHECKOUT,
        parentID: null,
        target: 'project',
      },
    });

    useGitStore.setState({ ensureStatus: async () => {} });
    useNodesStore.getState().applyMarks(parseNodeMarks([{
      id: MACHINE, name: 'island', state: 'complete', reach: 'online',
      projects: [{ directory: CHECKOUT, path: '/srv/checkout', hubProjectDirectory: PROJECT.path, hubProjectDirectories: [PROJECT.path] }],
    }]) ?? []);

    const target = React.createRef<ReturnType<typeof useDraftTarget>>();
    const Probe = () => {
      target.current = useDraftTarget(true);
      return null;
    };
    const container = document.createElement('div');
    document.body.append(container);
    const root = createRoot(container);
    await act(async () => {
      root.render(
        <I18nProvider>
          <RuntimeAPIContext.Provider value={createWebAPIs()}>
            <Probe />
          </RuntimeAPIContext.Provider>
        </I18nProvider>,
      );
    });

    expect(target.current?.selectedDraftBranchLabel).toBe('checkout');

    await act(async () => {
      useGitStore.setState({ directories: new Map([[CHECKOUT, {
        isGitRepo: true,
        repoUnreadable: null,
        status: { current: 'main', tracking: null, ahead: 0, behind: 0, files: [], isClean: true },
        linesOwed: false,
        branches: { all: ['main'], current: 'main', branches: {} },
        log: null,
        identity: null,
        diffCache: new Map(),
        indexRevision: 0,
        lastRepoCheckAt: Date.now(),
        lastStatusFetch: Date.now(),
        lastStatusChange: 0,
        lastLogFetch: 0,
        lastBranchesFetch: Date.now(),
        lastIdentityFetch: 0,
        logMaxCount: 25,
        askedRemoteOnlyBranches: [],
        isLoadingStatus: false,
        isLoadingLog: false,
        isLoadingBranches: false,
        isLoadingIdentity: false,
      }]]) });
    });
    expect(target.current?.selectedDraftBranchLabel).toBe('main');
    expect(target.current?.machineBranchOptions).toEqual([{ value: CHECKOUT, label: 'main' }]);

    await act(async () => root.unmount());
  });
});
