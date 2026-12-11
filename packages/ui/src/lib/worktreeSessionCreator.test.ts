import { beforeEach, describe, expect, mock, test } from 'bun:test';
import type { CreateWorktreeArgs, ProjectRef } from '@/lib/worktrees/worktreeManager';

const project: ProjectRef = { id: 'project-1', path: '/repo' };

type DraftState = {
  draftId: number;
  open: boolean;
  target: 'chat' | 'project';
  selectedProjectId?: string | null;
  directoryOverride: string | null;
  pendingWorktreeRequestId?: string | null;
  bootstrapPendingDirectory?: string | null;
  preserveDirectoryOverride?: boolean;
  parentID: string | null;
  title?: string;
  initialPrompt?: string;
};

const emptyDraft = (): DraftState => ({
  draftId: 1,
  open: false,
  target: 'project',
  selectedProjectId: null,
  directoryOverride: null,
  pendingWorktreeRequestId: null,
  bootstrapPendingDirectory: null,
  preserveDirectoryOverride: false,
  parentID: null,
});

let draftState = emptyDraft();
let activeProject: { id: string; path: string } | null = { id: project.id, path: project.path };
let resolvedCommands: string[] | null = null;
let setupLookup = async (): Promise<string[] | null> => resolvedCommands;
let skippableSetupLookup = async (): Promise<string[]> => resolvedCommands ?? [];
const createdPayloads: CreateWorktreeArgs[] = [];
const createdIn: string[] = [];
const draftsAtGitCheck: Array<{ pending: string | null; directory: string | null }> = [];
let isGitRepository = true;
let gitCheck = async (): Promise<boolean> => isGitRepository;
const rejectedRequests: Array<{ id: string; message: string; kept?: string }> = [];
const resolvedRequests: Array<{ id: string; directory: string }> = [];
const directories: string[] = [];
const toastErrors: string[] = [];

const sessionStoreState = {
  get newSessionDraft() {
    return draftState;
  },
  overrideNewSessionDraftTarget: (patch: Partial<DraftState>) => {
    draftState = { ...draftState, ...patch };
  },
  openNewSessionDraft: (options: Partial<DraftState>) => {
    draftState = { ...emptyDraft(), ...options, open: true, target: 'project' };
  },
  closeNewSessionDraft: () => {
    draftState = emptyDraft();
  },
  resolvePendingDraftWorktreeTarget: (requestId: string, directory: string | null) => {
    if (draftState.pendingWorktreeRequestId !== requestId) return;
    draftState = { ...draftState, pendingWorktreeRequestId: null, directoryOverride: directory };
  },
  setDraftBootstrapPendingDirectory: (directory: string | null) => {
    draftState = { ...draftState, bootstrapPendingDirectory: directory };
  },
};

mock.module('@/components/ui', () => ({
  toast: {
    error: (title: string) => {
      toastErrors.push(title);
    },
    success: mock(),
  },
}));

mock.module('@/lib/gitApi', () => ({
  checkIsGitRepository: async () => {
    draftsAtGitCheck.push({ pending: draftState.pendingWorktreeRequestId ?? null, directory: draftState.directoryOverride });
    return gitCheck();
  },
  resolveGitPrimaryRoot: async () => project.path,
  resolveGitRepositoryPrefix: async () => '',
  validateWorktreeDirectory: async () => ({ valid: true, insideWorktreeRoot: true }),
}));

mock.module('@/lib/git/branchNameGenerator', () => ({
  generateBranchName: () => 'generated-branch',
}));

mock.module('@/lib/modelIdentifier', () => ({
  parseModelIdentifier: () => null,
}));

mock.module('@/lib/openchamberConfig', () => ({
  getWorktreeSetupWaitEnabled: async () => false,
}));

mock.module('@/lib/sharedTrustConfirmation', () => ({
  resolveWorktreeSetupCommands: () => skippableSetupLookup(),
  resolveWorktreeSetupCommandsOrCancel: () => setupLookup(),
}));

mock.module('@/lib/pathNormalization', () => ({
  normalizePath: (value: string | null) => value,
  normalizeTerminalDirectory: (value: string) => value,
}));

mock.module('@/lib/projectResolution', () => ({
  resolveProjectForDirectory: () => null,
}));

mock.module('@/lib/worktrees/worktreeBootstrap', () => ({
  waitForWorktreeBootstrap: mock(async () => undefined),
  waitForWorktreeGitReady: async () => undefined,
}));

mock.module('@/lib/worktrees/worktreeStatus', () => ({
  getRootBranch: async () => 'main',
}));

mock.module('@/lib/worktrees/worktreeManager', () => ({
  removeProjectWorktree: mock(async () => undefined),
}));

mock.module('@/lib/worktrees/worktreeCreate', () => ({
  createWorktreeWithDefaults: async (target: ProjectRef, args: CreateWorktreeArgs) => {
    createdPayloads.push(args);
    createdIn.push(`${target.id}:${target.path}`);
    return {
      source: 'sdk',
      name: 'generated-branch',
      path: '/repo/.oc/worktrees/generated-branch',
      projectDirectory: project.path,
      branch: 'generated-branch',
      label: 'generated-branch',
    };
  },
}));

mock.module('@/lib/worktrees/pendingDraftWorktree', () => ({
  createPendingDraftWorktreeRequest: () => 'request-1',
  rejectPendingDraftWorktreeRequest: (id: string, error: Error, options?: { refusal?: Error }) => {
    rejectedRequests.push({ id, message: error.message, kept: options?.refusal?.message });
  },
  resolvePendingDraftWorktreeRequest: (id: string, directory: string) => {
    resolvedRequests.push({ id, directory });
  },
  waitForPendingDraftWorktreeRequest: async () => '/repo/.oc/worktrees/generated-branch',
}));

mock.module('@/sync/session-ui-store', () => ({
  useSessionUIStore: { getState: () => sessionStoreState },
}));

mock.module('@/stores/useProjectsStore', () => ({
  useProjectsStore: {
    getState: () => ({
      getActiveProject: () => activeProject,
    }),
  },
}));

mock.module('@/stores/useConfigStore', () => ({
  useConfigStore: { getState: () => ({}) },
}));

mock.module('@/stores/contextStore', () => ({
  useContextStore: { getState: () => ({}) },
}));

mock.module('@/stores/useDirectoryStore', () => ({
  useDirectoryStore: {
    getState: () => ({
      setDirectory: (directory: string) => {
        directories.push(directory);
      },
    }),
  },
}));

const { createQuickWorktree, createWorktreeDraft, createWorktreeSessionForNewBranch } = await import('./worktreeSessionCreator');

describe('quick worktree trust', () => {
  beforeEach(() => {
    draftState = emptyDraft();
    activeProject = { id: project.id, path: project.path };
    resolvedCommands = null;
    setupLookup = async () => resolvedCommands;
    skippableSetupLookup = async () => resolvedCommands ?? [];
    createdPayloads.length = 0;
    createdIn.length = 0;
    draftsAtGitCheck.length = 0;
    isGitRepository = true;
    gitCheck = async () => isGitRepository;
    rejectedRequests.length = 0;
    resolvedRequests.length = 0;
    directories.length = 0;
    toastErrors.length = 0;
  });

  test('a cancelled trust prompt creates no worktree', async () => {
    expect(await createQuickWorktree(project, { cancelOnTrustDismiss: true, isCurrentVisit: () => true })).toBeNull();
    expect(createdPayloads).toHaveLength(0);
  });

  test('a cancelled prompt rolls the draft back instead of leaving Creating... up', async () => {
    draftState = {
      ...emptyDraft(),
      open: true,
      selectedProjectId: project.id,
      directoryOverride: '/repo/.oc/worktrees/existing',
      preserveDirectoryOverride: true,
    };

    expect(await createWorktreeDraft()).toBeNull();

    expect(createdPayloads).toHaveLength(0);
    expect(rejectedRequests.map((request) => request.id)).toEqual(['request-1']);
    expect(draftState.open).toBe(true);
    expect(draftState.pendingWorktreeRequestId).toBeNull();
    expect(draftState.directoryOverride).toBe('/repo/.oc/worktrees/existing');
    expect(draftState.bootstrapPendingDirectory).toBeNull();
    expect(toastErrors).toEqual([]);
  });

  test('a cancelled prompt closes the draft it opened for the worktree', async () => {
    expect(await createWorktreeDraft()).toBeNull();

    expect(draftState.open).toBe(false);
    expect(draftState.pendingWorktreeRequestId).toBeNull();
  });

  // A quick worktree belongs to the visit it was asked in. When its setup
  // commands are looked up across a switch, also one away and back, nothing is
  // created on either server, and the draft is not rolled back on the server the
  // window is on; its pending worktree ends as cancelled instead of waiting.
  for (const route of ['to another server', 'away and back'] as const) test(`a quick worktree whose setup lookup answers after a switch ${route} creates nothing`, async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    let asked: () => void = () => {};
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    setupLookup = async () => {
      asked();
      await answered;
      return ['cp .env.example .env'];
    };
    const creating = createWorktreeDraft();
    await asking;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    try {
      answer();
      expect(await creating).toBeNull();
      expect({ created: createdPayloads, rejected: rejectedRequests, toasts: toastErrors })
        .toEqual({ created: [], toasts: [], rejected: [{
          id: 'request-1', message: 'Message was not sent because the runtime changed.',
          kept: 'Creating the new worktree stopped because the server changed. Start a new session to try again.',
        }] });
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });

  // The Git check of a machine folder belongs to that visit too: answered after
  // a switch, it shows nothing and gives back no draft on the server the window
  // is on.
  for (const route of ['to another server', 'away and back'] as const) test(`a machine folder whose Git check answers after a switch ${route} shows nothing and gives no draft back`, async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    let answer: () => void = () => {};
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    let asked: () => void = () => {};
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    gitCheck = async () => {
      asked();
      await answered;
      return false;
    };
    const machineFolder = '/nodes/f0f00f5875a1/home/me/notes';
    draftState = { ...emptyDraft(), open: true, selectedProjectId: project.id, directoryOverride: '/repo' };
    const creating = createWorktreeDraft({ project: { id: project.id, path: machineFolder } });
    await asking;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    try {
      answer();
      expect(await creating).toBeNull();
      expect({ draft: [draftState.pendingWorktreeRequestId, draftState.directoryOverride], rejected: rejectedRequests.map((request) => request.id), toasts: toastErrors })
        .toEqual({ draft: ['request-1', machineFolder], rejected: ['request-1'], toasts: [] });
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    }
  });

  // A worktree for a plan or a todo belongs to the visit it was asked in: when
  // its Git check answers after a switch away and back it shows nothing, and
  // when its setup lookup does it creates no worktree.
  for (const step of ['Git check', 'setup lookup'] as const) test(`a plan or todo worktree whose ${step} answers after a switch away and back ${step === 'Git check' ? 'shows' : 'creates'} nothing`, async () => {
    const { getRuntimeKey, switchRuntimeEndpoint } = await import('@/lib/runtime-switch');
    const homeKey = getRuntimeKey();
    const switchAwayAndBack = () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    };
    if (step === 'Git check') gitCheck = async () => { switchAwayAndBack(); return false; };
    else skippableSetupLookup = async () => { switchAwayAndBack(); return ['cp .env.example .env']; };
    expect(await createWorktreeSessionForNewBranch('/nodes/f0f00f5875a1/home/me/notes', 'plan-branch')).toBeNull();
    expect({ created: createdPayloads, toasts: toastErrors }).toEqual({ created: [], toasts: [] });
  });

  test('skipping the shared commands still creates the worktree with the personal ones', async () => {
    resolvedCommands = ['cp .env.example .env'];

    expect(await createWorktreeDraft()).toBe('/repo/.oc/worktrees/generated-branch');

    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0]?.setupCommands).toEqual(['cp .env.example .env']);
    expect(resolvedRequests).toEqual([{ id: 'request-1', directory: '/repo/.oc/worktrees/generated-branch' }]);
    expect(directories).toContain('/repo/.oc/worktrees/generated-branch');
    expect(draftState.pendingWorktreeRequestId).toBeNull();
    expect(toastErrors).toEqual([]);
  });

  test('trusting the shared commands creates the worktree with the full list', async () => {
    resolvedCommands = ['bun install', 'cp .env.example .env'];

    expect(await createWorktreeDraft()).toBe('/repo/.oc/worktrees/generated-branch');

    expect(createdPayloads).toHaveLength(1);
    expect(createdPayloads[0]?.setupCommands).toEqual(['bun install', 'cp .env.example .env']);
  });

  test("a worktree of a machine is made in the machine's project, while the draft stays on this project", async () => {
    resolvedCommands = [];
    const machineRoot = '/nodes/f0f00f5875a1/home/me/app';

    expect(await createWorktreeDraft({ project: { id: project.id, path: machineRoot } })).toBe('/repo/.oc/worktrees/generated-branch');

    expect(createdIn).toEqual([`${project.id}:${machineRoot}`]);
    expect(draftState.selectedProjectId).toBe(project.id);
    expect(draftState.directoryOverride).toBe('/repo/.oc/worktrees/generated-branch');
  });

  test("a machine's quick worktree holds the draft on the machine before it asks the machine anything", async () => {
    resolvedCommands = [];
    const machineRoot = '/nodes/f0f00f5875a1/home/me/app';
    draftState = { ...emptyDraft(), open: true, selectedProjectId: project.id, directoryOverride: '/repo' };

    await createWorktreeDraft({ project: { id: project.id, path: machineRoot } });

    expect(draftsAtGitCheck).toEqual([{ pending: 'request-1', directory: machineRoot }]);
  });

  test('a folder that is no repository gives the draft back as it was', async () => {
    isGitRepository = false;
    draftState = { ...emptyDraft(), open: true, selectedProjectId: project.id, directoryOverride: '/repo' };

    expect(await createWorktreeDraft({ project: { id: project.id, path: '/nodes/f0f00f5875a1/home/me/notes' } })).toBeNull();

    expect(createdPayloads).toHaveLength(0);
    expect([draftState.pendingWorktreeRequestId, draftState.directoryOverride]).toEqual([null, '/repo']);
    expect(toastErrors).toEqual(['Not a Git repository']);
  });

  test("a local folder that is no repository leaves the chat and the draft as they were", async () => {
    isGitRepository = false;
    const reading = emptyDraft();
    draftState = reading;

    expect(await createWorktreeDraft()).toBeNull();

    expect(draftsAtGitCheck).toEqual([{ pending: null, directory: null }]);
    expect(draftState).toBe(reading);
    expect(rejectedRequests).toEqual([]);
    expect(toastErrors).toEqual(['Not a Git repository']);
  });
});
