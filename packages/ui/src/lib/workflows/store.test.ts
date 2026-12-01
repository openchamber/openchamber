import { describe, expect, test } from 'bun:test';

import { useUIStore } from '@/stores/useUIStore';
import type { WorkflowRun } from './model';
import { createWorkflowRunsStore } from './store';

const run = (overrides: Partial<WorkflowRun> = {}): WorkflowRun => ({
  id: 'wf_one',
  parentSessionId: 'ses_parent',
  directory: '/repo',
  name: 'audit-routes',
  description: 'Audit every route',
  state: 'awaiting-approval',
  attempt: 0,
  createdAt: 1,
  currentPhase: null,
  phases: ['Audit'],
  agents: [],
  logs: [],
  ...overrides,
});

const deferred = <T,>() => {
  let resolve: (value: T) => void = () => {};
  let reject: (error: Error) => void = () => {};
  const promise = new Promise<T>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
};

describe('workflow runs store', () => {
  test('reads a session once and then follows events', async () => {
    const store = createWorkflowRunsStore(async () => [run()]);
    await store.getState().load('ses_parent');
    store.getState().apply(run({ state: 'running', attempt: 1 }));
    store.getState().apply(run({ id: 'wf_two', createdAt: 2 }));

    const held = store.getState().bySession.ses_parent;
    expect(held?.status).toBe('ready');
    expect(held?.runs.map((entry) => [entry.id, entry.state])).toEqual([['wf_one', 'running'], ['wf_two', 'awaiting-approval']]);
  });

  test('keeps a deleted run out, even from a read or an event that was on its way', async () => {
    const reply = deferred<WorkflowRun[]>();
    const store = createWorkflowRunsStore(() => reply.promise);
    store.getState().apply(run({ state: 'completed' }));
    const loading = store.getState().load('ses_parent');
    store.getState().remove('ses_parent', 'wf_one');
    store.getState().apply(run({ state: 'completed', attempt: 2 }));
    reply.resolve([run({ state: 'completed' })]);
    await loading;
    expect(store.getState().bySession.ses_parent?.runs).toEqual([]);
  });

  test("reads a directory's runs of every session into their sessions, keeping deleted ones out", async () => {
    const store = createWorkflowRunsStore(async () => [], async () => [
      run({ id: 'wf_a', parentSessionId: 'ses_a', state: 'completed' }),
      run({ id: 'wf_b', parentSessionId: 'ses_b', state: 'running' }),
      run({ id: 'wf_gone', parentSessionId: 'ses_b', state: 'completed' }),
    ]);
    store.getState().remove('ses_b', 'wf_gone');
    await store.getState().loadDirectory(['/repo']);
    const state = store.getState();
    expect(state.byDirectory['/repo']).toBe('ready');
    expect(state.bySession.ses_a?.runs.map((entry) => entry.id)).toEqual(['wf_a']);
    expect(state.bySession.ses_b?.runs.map((entry) => entry.id)).toEqual(['wf_b']);
  });

  test('keeps a run an event changed while a read was on its way', async () => {
    const reply = deferred<WorkflowRun[]>();
    const store = createWorkflowRunsStore(() => reply.promise);
    const loading = store.getState().load('ses_parent');
    store.getState().apply(run({ state: 'running' }));
    reply.resolve([run({ state: 'awaiting-approval' })]);
    await loading;

    expect(store.getState().bySession.ses_parent?.runs.map((entry) => entry.state)).toEqual(['running']);
  });

  test('a failed read keeps the runs already held', async () => {
    const store = createWorkflowRunsStore(async () => {
      throw new Error('offline');
    });
    store.getState().apply(run({ state: 'running' }));
    await store.getState().load('ses_parent');

    const held = store.getState().bySession.ses_parent;
    expect(held?.status).toBe('error');
    expect(held?.runs.map((entry) => entry.state)).toEqual(['running']);
  });

  test('a project read already in flight cannot replace a fresh session answer', async () => {
    const project = deferred<WorkflowRun[]>();
    const store = createWorkflowRunsStore(async () => [], () => project.promise);
    const projectRead = store.getState().loadDirectory(['/repo']);
    await store.getState().load('ses_parent');
    project.resolve([run()]);
    await projectRead;
    expect(store.getState().bySession.ses_parent).toMatchObject({ status: 'ready', runs: [] });
  });

  for (const loaded of [false, true]) {
    test(`retry clears the error and shares the in-flight read (loaded: ${loaded})`, async () => {
      const reply = deferred<WorkflowRun[]>();
      let reads = 0;
      const store = createWorkflowRunsStore(async () => {
        reads += 1;
        if (loaded && reads === 1) return [run()];
        if (reads === (loaded ? 2 : 1)) throw new Error('offline');
        return reply.promise;
      });
      if (loaded) await store.getState().load('ses_parent');
      await store.getState().load('ses_parent');
      expect(store.getState().bySession.ses_parent?.status).toBe('error');

      const before = reads;
      const first = store.getState().load('ses_parent');
      const second = store.getState().load('ses_parent');
      await Promise.resolve();
      expect(store.getState().bySession.ses_parent?.status).toBe(loaded ? 'ready' : 'loading');
      expect(reads - before).toBe(1);
      reply.resolve([run({ state: 'completed' })]);
      await Promise.all([first, second]);
      expect(store.getState().bySession.ses_parent?.runs.map((entry) => entry.state)).toEqual(['completed']);
    });
  }

  test('a read that was on its way when the runtime changed never lands', async () => {
    const stale = deferred<WorkflowRun[]>();
    const replies = [stale.promise, Promise.resolve([run({ id: 'wf_new' })])];
    const store = createWorkflowRunsStore(() => replies.shift()!);
    const old = store.getState().load('ses_parent');
    await Promise.resolve();
    store.getState().reset();
    await store.getState().load('ses_parent');
    stale.resolve([run({ id: 'wf_old' })]);
    await old;

    expect(store.getState().bySession.ses_parent?.runs.map((entry) => entry.id)).toEqual(['wf_new']);
  });

  test('reads again the sessions a surface asked about, after a gap in events', async () => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    let reads = 0;
    const store = createWorkflowRunsStore(async (sessionId) => {
      reads += 1;
      return [run({ parentSessionId: sessionId, state: reads > 1 ? 'completed' : 'running' })];
    });
    await store.getState().load('ses_parent');
    // A session known only from an event was never shown, so it is not read.
    store.getState().apply(run({ id: 'wf_other', parentSessionId: 'ses_other' }));
    store.getState().reloadLoaded();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reads).toBe(2);
    expect(store.getState().bySession.ses_parent?.runs.map((entry) => entry.state)).toEqual(['completed']);
  });

  test('a reconnect during a session read queues one fresh read and lets the project update the run', async () => {
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    const running = run({ state: 'running' });
    const completed = run({ state: 'completed' });
    const stale = deferred<WorkflowRun[]>();
    const fresh = deferred<WorkflowRun[]>();
    const freshStarted = deferred<void>();
    const project = deferred<WorkflowRun[]>();
    const projectReady = deferred<void>();
    let sessionReads = 0;
    let projectReads = 0;
    const store = createWorkflowRunsStore(
      () => {
        sessionReads += 1;
        if (sessionReads === 1) return stale.promise;
        freshStarted.resolve();
        return fresh.promise;
      },
      async () => ++projectReads === 1 ? [running] : project.promise,
    );
    await store.getState().loadDirectory(['/repo']);
    const first = store.getState().load('ses_parent');
    await Promise.resolve();
    expect(sessionReads).toBe(1);
    store.getState().reloadLoaded();
    const stop = store.subscribe((state) => {
      if (state.byDirectory['/repo'] === 'ready') projectReady.resolve();
    });
    let listed = false;
    const list = store.getState().load('ses_parent').then(() => { listed = true; });
    const repeated = store.getState().load('ses_parent');
    expect(sessionReads).toBe(1);

    stale.resolve([running]);
    await Promise.race([freshStarted.promise, first]);
    project.resolve([completed]);
    await projectReady.promise;
    stop();
    expect(store.getState().bySession.ses_parent?.runs.map(({ state }) => state)).toEqual(['completed']);
    expect(sessionReads).toBe(2);
    expect(listed).toBe(false);
    fresh.resolve([completed]);
    await Promise.all([first, list, repeated]);
    expect(sessionReads).toBe(2);
    expect(store.getState().bySession.ses_parent?.runs.map(({ state }) => state)).toEqual(['completed']);
  });

  test('after a gap while workflows are off, marks the lists unread instead of reading them', async () => {
    let reads = 0;
    const store = createWorkflowRunsStore(async (sessionId) => {
      reads += 1;
      return [run({ parentSessionId: sessionId })];
    });
    useUIStore.setState({ agentWorkflowFeatureAvailable: true, agentWorkflowToolEnabled: true });
    await store.getState().load('ses_parent');
    useUIStore.setState({ agentWorkflowToolEnabled: false });
    store.getState().reloadLoaded();
    await new Promise((resolve) => setTimeout(resolve, 0));

    expect(reads).toBe(1);
    // The surfaces read it again once workflows are turned on.
    expect(store.getState().bySession.ses_parent?.status).toBe('idle');
  });
});
