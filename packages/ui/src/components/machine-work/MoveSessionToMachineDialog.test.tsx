import { expect, test } from 'bun:test';
import { Window } from 'happy-dom';
import { act } from 'react';
import '@/stores/useDirectoryStore';

const machineId = '0123456789ab';
const sessionId = 'ses_00000000original';
const identity = 'example.invalid/owner/test';
const remote = '/home/me/test';
const secondRemote = '/home/me/test-2';
const commit = 'a1b2c3d4e5f60718293a4b5c6d7e8f9012345678';

interface PlanResponse {
  identity: string;
  branch: string | null;
  commit: string;
  needsPush: boolean;
  canPush: boolean;
  uncommitted: boolean;
  newFiles: string[];
  worktreeSupported?: boolean;
  checkouts: Array<{
    directory: string;
    name: string;
    holder?: { directory: string; dirty: boolean; headMatchesCommit: boolean; diverged: boolean } | null;
    branchDiverged?: boolean;
    branchClash?: boolean;
  }>;
}

const basePlan = (overrides: Partial<PlanResponse> = {}): PlanResponse => ({
  identity,
  branch: 'main',
  commit,
  needsPush: false,
  canPush: false,
  uncommitted: true,
  newFiles: [],
  worktreeSupported: true,
  checkouts: [{ directory: remote, name: 'test', holder: { directory: remote, dirty: false, headMatchesCommit: true, diverged: false }, branchDiverged: false }],
  ...overrides,
});

async function runDialogScenario(
  plan: PlanResponse,
  run: (helpers: {
    writes: Array<{ path: string; body: unknown }>;
    button: (name: string) => HTMLButtonElement | undefined;
    radio: (label: string) => HTMLButtonElement | null;
    setNextPostFailure: (error: { status: number; code: string; error: string } | null) => void;
    closed: () => boolean;
  }) => Promise<void>,
) {
  const selected = new Window({ url: 'http://localhost/' });
  const writes: Array<{ path: string; body: unknown }> = [];
  let nextPostFailure: { status: number; code: string; error: string } | null = null;
  let closed = false;
  const globals = {
    window: selected,
    document: selected.document,
    navigator: selected.navigator,
    HTMLElement: selected.HTMLElement,
    Element: selected.Element,
    Node: selected.Node,
    Event: selected.Event,
    CustomEvent: selected.CustomEvent,
    MutationObserver: selected.MutationObserver,
    ResizeObserver: selected.ResizeObserver,
    getComputedStyle: selected.getComputedStyle.bind(selected),
    requestAnimationFrame: selected.requestAnimationFrame.bind(selected),
    cancelAnimationFrame: selected.cancelAnimationFrame.bind(selected),
    localStorage: selected.localStorage,
    IS_REACT_ACT_ENVIRONMENT: true,
    fetch: async (input: string, init?: RequestInit) => {
      const { pathname } = new URL(input, selected.location.href);
      if (pathname.endsWith('/move') && (!init?.method || init.method === 'GET')) {
        return Response.json(plan);
      }
      if (pathname.endsWith('/move') && init?.method === 'POST') {
        const body: unknown = JSON.parse(String(init.body));
        writes.push({ path: pathname, body });
        if (nextPostFailure) {
          const failure = nextPostFailure;
          nextPostFailure = null;
          return Response.json({ error: failure.error, code: failure.code }, { status: failure.status });
        }
        return Response.json({
          nodeId: machineId,
          machine: 'Workshop',
          sessionId: 'ses_00000000movedcopy',
          directory: remote,
          key: `/nodes/${machineId}${remote}`,
          at: Date.now(),
          pushed: false,
        });
      }
      return Response.json({}, { status: 404 });
    },
  };
  const previous = new Map(Object.keys(globals).map((name) => [name, Object.getOwnPropertyDescriptor(globalThis, name)]));
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  const { I18nProvider } = await import('@/lib/i18n');
  const { parseNodeMarks, useNodesStore } = await import('@/lib/locations/nodes-store');
  const { useSessionUIStore } = await import('@/sync/session-ui-store');
  const { MoveSessionToMachineDialog } = await import('./MoveSessionToMachineDialog');
  const prevNodes = useNodesStore.getState();
  const prevSetCurrentSession = useSessionUIStore.getState().setCurrentSession;
  useNodesStore.getState().applyMarks(parseNodeMarks([{ id: machineId, name: 'Workshop', state: 'complete', reach: 'online' }]) ?? []);
  useSessionUIStore.setState({ setCurrentSession: async () => undefined });
  const host = document.createElement('div');
  document.body.append(host);
  const root = createRoot(host);
  const button = (name: string) => [...document.querySelectorAll('button')].find((entry) => entry.textContent?.trim() === name);
  const radio = (label: string) => document.querySelector<HTMLButtonElement>(`[role="radio"][aria-label="${label}"]`);
  try {
    await act(async () => root.render(
      <I18nProvider>
        <MoveSessionToMachineDialog sessionId={sessionId} title="Fix bug" machineId={machineId} source={null} onClose={() => { closed = true; }} />
      </I18nProvider>,
    ));
    await run({
      writes,
      button,
      radio,
      setNextPostFailure: (failure) => { nextPostFailure = failure; },
      closed: () => closed,
    });
  } finally {
    await act(async () => root.unmount());
    useSessionUIStore.setState({ setCurrentSession: prevSetCurrentSession });
    useNodesStore.setState(prevNodes);
    await selected.happyDOM.close();
    for (const [name, descriptor] of previous) {
      if (descriptor) Object.defineProperty(globalThis, name, descriptor);
      else Reflect.deleteProperty(globalThis, name);
    }
  }
}

test('defaults to existing checkout when clean and allows opting into a new worktree', async () => {
  await runDialogScenario(basePlan(), async ({ writes, button, radio, closed }) => {
    const existing = radio('Existing checkout');
    const worktree = radio('New worktree');
    expect(existing?.getAttribute('aria-checked')).toBe('true');
    expect(existing?.disabled).toBe(false);
    expect(worktree?.getAttribute('aria-checked')).toBe('false');

    await act(async () => worktree?.click());
    expect(worktree?.getAttribute('aria-checked')).toBe('true');
    await act(async () => button('Move')?.click());
    expect(writes).toEqual([{
      path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`,
      body: { projectDirectory: remote, push: false, destination: 'worktree' },
    }]);
    expect(closed()).toBe(true);
  });
});

test('pre-selects new worktree and disables existing checkout when the holder has unrelated dirty changes', async () => {
  await runDialogScenario(basePlan({
    checkouts: [{ directory: remote, name: 'test', holder: { directory: remote, dirty: true, headMatchesCommit: false, diverged: false }, branchDiverged: false }],
  }), async ({ writes, button, radio }) => {
    const existing = radio('Existing checkout');
    const worktree = radio('New worktree');
    expect(existing?.disabled).toBe(true);
    expect(worktree?.getAttribute('aria-checked')).toBe('true');
    expect(document.body.textContent).toContain(`main has uncommitted changes at ${remote}.`);

    await act(async () => button('Move')?.click());
    expect(writes).toEqual([{
      path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`,
      body: { projectDirectory: remote, push: false, destination: 'worktree' },
    }]);
  });
});

for (const uncommitted of [true, false]) {
  test(`keeps existing checkout selectable when it is dirty at the same commit, with carried work: ${uncommitted}`, async () => {
    await runDialogScenario(basePlan({
      uncommitted,
      checkouts: [{ directory: remote, name: 'test', holder: { directory: remote, dirty: true, headMatchesCommit: true, diverged: false }, branchDiverged: false }],
    }), async ({ writes, button, radio }) => {
      const existing = radio('Existing checkout');
      const worktree = radio('New worktree');
      expect(worktree?.getAttribute('aria-checked')).toBe('true');
      expect(existing?.disabled).toBe(false);

      await act(async () => existing?.click());
      await act(async () => button('Move')?.click());
      expect(writes).toEqual([{
        path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`,
        body: { projectDirectory: remote, push: false },
      }]);
    });
  });
}

test('recovers from a clean-to-dirty race by switching to new worktree', async () => {
  await runDialogScenario(basePlan(), async ({ writes, button, radio, setNextPostFailure, closed }) => {
    setNextPostFailure({ status: 409, code: 'checkout_dirty', error: `main is checked out at ${remote} with changes of its own; commit or stash them there first` });
    await act(async () => button('Move')?.click());
    expect(closed()).toBe(false);
    expect(document.body.textContent).toContain('changes of its own');

    await act(async () => radio('New worktree')?.click());
    expect(document.body.textContent).not.toContain('changes of its own');

    await act(async () => button('Move')?.click());
    expect(writes).toEqual([
      { path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`, body: { projectDirectory: remote, push: false } },
      { path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`, body: { projectDirectory: remote, push: false, destination: 'worktree' } },
    ]);
    expect(closed()).toBe(true);
  });
});

test('hides destination choice on older targets without worktree support', async () => {
  await runDialogScenario(basePlan({
    worktreeSupported: false,
    checkouts: [{ directory: remote, name: 'test' }],
  }), async ({ writes, button, radio }) => {
    expect(radio('New worktree')).toBeNull();
    await act(async () => button('Move')?.click());
    expect(writes).toEqual([{
      path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`,
      body: { projectDirectory: remote, push: false },
    }]);
  });
});

test('updates default destination when switching between registered checkouts', async () => {
  await runDialogScenario(basePlan({
    checkouts: [
      { directory: remote, name: 'test', holder: { directory: remote, dirty: false, headMatchesCommit: true, diverged: false }, branchDiverged: false },
      { directory: secondRemote, name: 'test-2', holder: null, branchDiverged: true },
    ],
  }), async ({ radio }) => {
    expect(radio('Existing checkout')?.getAttribute('aria-checked')).toBe('true');
    await act(async () => radio(secondRemote)?.click());
    expect(radio('New worktree')?.getAttribute('aria-checked')).toBe('true');
    expect(radio('Existing checkout')?.disabled).toBe(true);
    expect(document.body.textContent).toContain('main on Workshop has diverged from this commit.');
  });
});

for (const code of ['branch_diverged', 'branch_name_conflict']) {
  test(`reveals new worktree option after a post-plan ${code} error on an unheld branch`, async () => {
    await runDialogScenario(basePlan({
      checkouts: [{ directory: remote, name: 'test', holder: null, branchDiverged: false }],
    }), async ({ writes, button, radio, setNextPostFailure, closed }) => {
      expect(radio('New worktree')).toBeNull();
      setNextPostFailure({ status: 409, code, error: 'the branch cannot be used there' });
      await act(async () => button('Move')?.click());
      expect(closed()).toBe(false);
      expect(document.body.textContent).toContain('cannot be used there');
      expect(radio('New worktree')).not.toBeNull();

      await act(async () => radio('New worktree')?.click());
      expect(document.body.textContent).not.toContain('cannot be used there');
      await act(async () => button('Move')?.click());
      expect(writes).toEqual([
        { path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`, body: { projectDirectory: remote, push: false } },
        { path: `/api/openchamber/nodes/${machineId}/sessions/${sessionId}/move`, body: { projectDirectory: remote, push: false, destination: 'worktree' } },
      ]);
      expect(closed()).toBe(true);
    });
  });
}

test('distinguishes a branch-name clash from branch divergence in the plan notice', async () => {
  await runDialogScenario(basePlan({
    branch: 'feat/login',
    checkouts: [{ directory: remote, name: 'test', holder: null, branchDiverged: false, branchClash: true }],
  }), async ({ radio }) => {
    expect(radio('New worktree')?.getAttribute('aria-checked')).toBe('true');
    expect(radio('Existing checkout')?.disabled).toBe(true);
    expect(document.body.textContent).toContain('feat/login conflicts with another branch name on Workshop.');
    expect(document.body.textContent).not.toContain('has diverged');
  });
});
