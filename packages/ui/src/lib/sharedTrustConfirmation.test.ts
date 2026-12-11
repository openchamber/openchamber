import { beforeEach, describe, expect, mock, test } from 'bun:test';

import type { ProjectSetup } from './openchamberConfig';
import { switchRuntimeEndpoint } from './runtime-switch';

const project = { id: 'p', path: '/repo' };
const stays = () => true;

let setup: ProjectSetup;
let patches: Array<Record<string, unknown>> = [];
let saveOk = true;

let readFails = false;
let readGate: Promise<void> | null = null;
let setupGate: Promise<void> | null = null;
let setupReads = 0;
let saveGate: Promise<void> | null = null;

mock.module('./openchamberConfig', () => ({
  getProjectSetup: mock(async () => {
    setupReads += 1;
    const gate = setupGate;
    setupGate = null;
    if (gate) await gate;
    return setup;
  }),
  fetchProjectSetup: mock(async () => {
    const gate = readGate;
    readGate = null;
    if (gate) await gate;
    if (readFails) throw new Error('HTTP 500');
    return setup;
  }),
  updateProjectSetup: mock(async (_project: unknown, patch: Record<string, unknown>) => {
    patches.push(patch);
    const gate = saveGate;
    saveGate = null;
    if (gate) await gate;
    return saveOk;
  }),
}));

const {
  ensureSharedSetupTrusted,
  getSharedTrustConfirmationSnapshot,
  resetSharedSetupTrust,
  resolveWorktreeSetupCommands,
  resolveWorktreeSetupCommandsOrCancel,
  resolveWorktreeTeardownCommands,
  settleSharedTrustConfirmation,
} = await import('./sharedTrustConfirmation');

const baseSetup = (): ProjectSetup => ({
  trust: { hash: 'sha256:abc', trusted: false },
  setupWorktree: ['bun install', 'cp .env.example .env'],
  setupWorktreeWait: false,
  teardownWorktree: ['docker compose down', 'rm -f .dev.pid'],
  projectActions: [{ id: 'dev', name: 'Dev', command: 'bun run dev', source: 'shared' }],
  projectActionsPrimaryId: null,
  draftStarters: [],
  shared: {
    status: 'ok',
    path: '.openchamber/project.json',
    setupWorktree: ['bun install'],
    setupWorktreeWait: null,
    teardownWorktree: ['docker compose down'],
    projectActions: [{ id: 'dev', name: 'Dev', command: 'bun run dev' }],
    draftStarters: [],
    plansDir: null,
  },
  personal: {
    setupWorktree: ['cp .env.example .env'],
    setupWorktreeWait: null,
    setupWorktreeMode: 'append',
    teardownWorktree: ['rm -f .dev.pid'],
    createWorktreeCommand: '',
    projectActions: [],
    projectActionsPrimaryId: null,
    draftStarters: [],
    hiddenSharedActionIds: [],
    sharedTrust: null,
    notesTodosInRepository: false,
  },
});

describe('shared trust confirmation', () => {
  beforeEach(() => {
    setup = baseSetup();
    patches = [];
    saveOk = true;
    readFails = false;
    if (getSharedTrustConfirmationSnapshot()) settleSharedTrustConfirmation('skip');
  });

  test('runs without asking when the current commands were trusted before', async () => {
    setup.trust.trusted = true;
    expect(await ensureSharedSetupTrusted(project, setup)).toBe(true);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
    expect(patches).toEqual([]);
  });

  test('runs without asking when nothing in the shared file executes', async () => {
    setup.trust = { hash: null, trusted: true };
    expect(await ensureSharedSetupTrusted(project, setup)).toBe(true);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
  });

  test('asks with the exact commands and records a trust answer against the hash', async () => {
    const pending = ensureSharedSetupTrusted(project, setup);
    const request = getSharedTrustConfirmationSnapshot();
    expect(request?.sharedPath).toBe('.openchamber/project.json');
    expect(request?.setupCommands).toEqual(['bun install']);
    expect(request?.actions).toEqual([{ id: 'dev', name: 'Dev', command: 'bun run dev' }]);

    settleSharedTrustConfirmation('trust');
    expect(await pending).toBe(true);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
    expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
  });

  test('skip runs only the personal commands and records nothing', async () => {
    const pending = resolveWorktreeSetupCommands(project, 'machine', stays);
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.dismissChoice).toBe('skip');
    settleSharedTrustConfirmation('skip');
    expect(await pending).toEqual(['cp .env.example .env']);
    expect(patches).toEqual([]);
  });

  test('a cancellable worktree request is dismissed as cancelled, not skipped', async () => {
    const pending = resolveWorktreeSetupCommandsOrCancel(project, 'machine', stays);
    await Promise.resolve();
    const request = getSharedTrustConfirmationSnapshot();
    expect(request?.dismissChoice).toBe('cancel');

    settleSharedTrustConfirmation(request?.dismissChoice ?? 'skip');
    expect(await pending).toBeNull();
    expect(patches).toEqual([]);
  });

  test('a newer request cancels a pending cancellable request', async () => {
    const first = resolveWorktreeSetupCommandsOrCancel(project, 'machine', stays);
    await Promise.resolve();
    const second = resolveWorktreeSetupCommands(project, 'machine', stays);

    expect(await first).toBeNull();
    settleSharedTrustConfirmation('skip');
    expect(await second).toEqual(['cp .env.example .env']);
  });

  test('a cancellable request that is trusted runs the full command list', async () => {
    const pending = resolveWorktreeSetupCommandsOrCancel(project, 'machine', stays);
    await Promise.resolve();
    settleSharedTrustConfirmation('trust');
    expect(await pending).toEqual(['bun install', 'cp .env.example .env']);
    expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
  });

  test('trust resolves the full command list; a trusted project never asks', async () => {
    const pending = resolveWorktreeSetupCommands(project, 'machine', stays);
    await Promise.resolve();
    settleSharedTrustConfirmation('trust');
    expect(await pending).toEqual(['bun install', 'cp .env.example .env']);

    setup.trust.trusted = true;
    expect(await resolveWorktreeSetupCommands(project, 'machine', stays)).toEqual(['bun install', 'cp .env.example .env']);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
  });

  test('replace mode and a shared file without setup commands never ask', async () => {
    setup.personal.setupWorktreeMode = 'replace';
    setup.setupWorktree = ['cp .env.example .env'];
    expect(await resolveWorktreeSetupCommands(project, 'machine', stays)).toEqual(['cp .env.example .env']);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();

    setup = baseSetup();
    setup.shared.setupWorktree = [];
    setup.setupWorktree = ['cp .env.example .env'];
    expect(await resolveWorktreeSetupCommands(project, 'machine', stays)).toEqual(['cp .env.example .env']);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
  });

  test('a newer request settles the pending one as skip', async () => {
    const first = ensureSharedSetupTrusted(project, setup);
    const second = ensureSharedSetupTrusted(project, setup);
    expect(await first).toBe(false);
    settleSharedTrustConfirmation('trust');
    expect(await second).toBe(true);
  });

  test('a failed record still honours the answer this once', async () => {
    saveOk = false;
    const pending = ensureSharedSetupTrusted(project, setup);
    settleSharedTrustConfirmation('trust');
    expect(await pending).toBe(true);
  });

  test('teardown asks with the shared teardown commands; skip or closing runs only the personal ones', async () => {
    const pending = resolveWorktreeTeardownCommands(project);
    await Promise.resolve();
    const request = getSharedTrustConfirmationSnapshot();
    expect(request?.teardownCommands).toEqual(['docker compose down']);
    expect(request?.dismissChoice).toBe('skip');

    settleSharedTrustConfirmation('skip');
    expect(await pending).toEqual(['rm -f .dev.pid']);
    expect(patches).toEqual([]);
  });

  test('teardown runs the shared commands, then the personal ones, once trusted', async () => {
    const pending = resolveWorktreeTeardownCommands(project);
    await Promise.resolve();
    settleSharedTrustConfirmation('trust');
    expect(await pending).toEqual(['docker compose down', 'rm -f .dev.pid']);
    expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
  });

  test('two teardowns in one project share one prompt and its answer', async () => {
    const first = resolveWorktreeTeardownCommands(project);
    const second = resolveWorktreeTeardownCommands(project);
    await Promise.resolve();
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.teardownCommands).toEqual(['docker compose down']);

    settleSharedTrustConfirmation('trust');
    expect(await first).toEqual(['docker compose down', 'rm -f .dev.pid']);
    expect(await second).toEqual(['docker compose down', 'rm -f .dev.pid']);
    expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
  });

  test('a later prompt waits for an open teardown prompt, and each gets its own answer', async () => {
    const otherProject = { id: 'other', path: '/other' };
    const teardown = resolveWorktreeTeardownCommands(project);
    await Promise.resolve();
    await Promise.resolve();
    const newSetup = resolveWorktreeSetupCommandsOrCancel(otherProject, 'machine', stays);
    await Promise.resolve();
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.project).toEqual(project);

    settleSharedTrustConfirmation('trust');
    expect(await teardown).toEqual(['docker compose down', 'rm -f .dev.pid']);
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.project).toEqual(otherProject);

    settleSharedTrustConfirmation('skip');
    expect(await newSetup).toEqual(['cp .env.example .env']);
  });

  for (const [label, hosts] of [['another host', ['trust-b']], ['a switch away and back', ['trust-c', 'trust-b']]] as const) {
    test(`a teardown prompt left from before ${label} saves no trust, and the next removal gets its own prompt`, async () => {
      const before = resolveWorktreeTeardownCommands(project);
      await Promise.resolve();
      await Promise.resolve();
      for (const host of hosts) switchRuntimeEndpoint({ apiBaseUrl: `http://${host}.test`, runtimeKey: host });
      const after = resolveWorktreeTeardownCommands(project);
      await Promise.resolve();
      await Promise.resolve();

      settleSharedTrustConfirmation('trust');
      await expect(before).rejects.toThrow('The server changed before the worktree was removed');
      expect(patches).toEqual([]);

      await Promise.resolve();
      expect(getSharedTrustConfirmationSnapshot()?.project).toEqual(project);
      settleSharedTrustConfirmation('trust');
      expect(await after).toEqual(['docker compose down', 'rm -f .dev.pid']);
      expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
    });
  }

  // A setup lookup given its visit stops when its config read returns after a
  // switch, also one away and back: it opens no prompt, records no trust and
  // hands back no commands.
  for (const variant of ['cancellable', 'skippable'] as const) for (const route of ['to another server', 'away and back'] as const) test(`a ${variant} worktree setup whose config read returns after a switch ${route} opens no prompt`, async () => {
    const { captureRuntimeInstance, getRuntimeKey } = await import('./runtime-switch');
    const homeKey = getRuntimeKey();
    let answerRead: () => void = () => undefined;
    setupGate = new Promise((resolve) => { answerRead = resolve; });
    const isCurrent = captureRuntimeInstance();
    const lookup = variant === 'cancellable' ? resolveWorktreeSetupCommandsOrCancel(project, 'machine', isCurrent) : resolveWorktreeSetupCommands(project, 'machine', isCurrent);
    switchRuntimeEndpoint({ apiBaseUrl: 'http://trust-setup.test', runtimeKey: 'trust-setup' });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    try {
      answerRead();
      expect(await lookup).toEqual(variant === 'cancellable' ? null : []);
      expect({ prompt: getSharedTrustConfirmationSnapshot(), patches }).toEqual({ prompt: null, patches: [] });
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    }
  });

  test('a trusted worktree setup given its visit hands back no commands after a switch away and back', async () => {
    const { captureRuntimeInstance, getRuntimeKey } = await import('./runtime-switch');
    const homeKey = getRuntimeKey();
    setup.trust.trusted = true;
    let answerRead: () => void = () => undefined;
    setupGate = new Promise((resolve) => { answerRead = resolve; });
    const lookup = resolveWorktreeSetupCommandsOrCancel(project, 'machine', captureRuntimeInstance());
    switchRuntimeEndpoint({ apiBaseUrl: 'http://trust-setup.test', runtimeKey: 'trust-setup' });
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    try {
      answerRead();
      expect(await lookup).toBeNull();
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    }
  });

  // A setup prompt opened by a lookup given its visit closes when that visit
  // passes, here by a switch away and back: nothing is left to answer,
  // no trust is saved and the lookup hands back no commands. A lookup whose
  // visit has already passed asks the server nothing, and one whose trust answer
  // is saved across a switch hands back nothing either.
  const promptOpened = async () => {
    for (let turn = 0; turn < 10 && !getSharedTrustConfirmationSnapshot(); turn += 1) await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.project).toEqual(project);
  };

  for (const variant of ['cancellable', 'skippable'] as const) test(`a ${variant} setup prompt open at a switch away and back closes, and its lookup hands back nothing`, async () => {
    const { captureRuntimeInstance, getRuntimeKey } = await import('./runtime-switch');
    const homeKey = getRuntimeKey();
    // The app's window, for the switch events the prompt listens to.
    const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
    const events = new EventTarget();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) } });
    const isCurrent = captureRuntimeInstance();
    const lookup = variant === 'cancellable' ? resolveWorktreeSetupCommandsOrCancel(project, 'machine', isCurrent) : resolveWorktreeSetupCommands(project, 'machine', isCurrent);
    try {
      await promptOpened();
      switchRuntimeEndpoint({ apiBaseUrl: 'http://trust-open.test', runtimeKey: 'trust-open' });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
      await Promise.resolve();
      expect(getSharedTrustConfirmationSnapshot()).toBeNull();
      expect(await lookup).toEqual(variant === 'cancellable' ? null : []);
      expect(patches).toEqual([]);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
      if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
      else Reflect.deleteProperty(globalThis, 'window');
    }
  });

  test('a setup lookup whose visit has passed before it starts reads and asks nothing', async () => {
    const readsBefore = setupReads;
    expect(await resolveWorktreeSetupCommandsOrCancel(project, 'machine', () => false)).toBeNull();
    expect({ reads: setupReads - readsBefore, prompt: getSharedTrustConfirmationSnapshot() }).toEqual({ reads: 0, prompt: null });
  });

  test('a trust answer saved across a switch hands back no commands', async () => {
    const { captureRuntimeInstance, getRuntimeKey } = await import('./runtime-switch');
    const homeKey = getRuntimeKey();
    let answerSave: () => void = () => undefined;
    saveGate = new Promise((resolve) => { answerSave = resolve; });
    const lookup = resolveWorktreeSetupCommands(project, 'space', captureRuntimeInstance());
    await promptOpened();
    settleSharedTrustConfirmation('trust');
    for (let turn = 0; turn < 10 && patches.length === 0; turn += 1) await Promise.resolve();
    expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
    switchRuntimeEndpoint({ apiBaseUrl: 'http://trust-save.test', runtimeKey: 'trust-save' });
    try {
      answerSave();
      expect(await lookup).toEqual([]);
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey });
    }
  });

  test('a teardown whose config read returns after a host switch opens no prompt, and the new host\'s removal asks for itself', async () => {
    let answerRead: () => void = () => undefined;
    readGate = new Promise((resolve) => { answerRead = resolve; });
    const before = resolveWorktreeTeardownCommands(project);
    switchRuntimeEndpoint({ apiBaseUrl: 'http://trust-d.test', runtimeKey: 'trust-d' });
    answerRead();
    await Promise.resolve();
    await Promise.resolve();

    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
    await expect(before).rejects.toThrow('The server changed before the worktree was removed');

    const after = resolveWorktreeTeardownCommands(project);
    await Promise.resolve();
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.project).toEqual(project);
    settleSharedTrustConfirmation('trust');
    expect(await after).toEqual(['docker compose down', 'rm -f .dev.pid']);
    expect(patches).toEqual([{ sharedTrustHash: 'sha256:abc' }]);
  });

  test('a teardown waiting behind another prompt opens none of its own after a host switch', async () => {
    const otherProject = { id: 'other', path: '/other' };
    const otherPrompt = resolveWorktreeTeardownCommands(otherProject);
    await Promise.resolve();
    await Promise.resolve();
    const waiting = resolveWorktreeTeardownCommands(project);
    await Promise.resolve();
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()?.project).toEqual(otherProject);

    switchRuntimeEndpoint({ apiBaseUrl: 'http://trust-e.test', runtimeKey: 'trust-e' });
    settleSharedTrustConfirmation('skip');
    const [otherStop, waitingStop] = [otherPrompt, waiting].map((request) => request.then(() => 'resolved', (error: Error) => error.message));
    expect(await otherStop).toBe('The server changed before the worktree was removed');
    await Promise.resolve();
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
    expect(await waitingStop).toBe('The server changed before the worktree was removed');
    expect(patches).toEqual([]);
  });

  test('teardown without shared commands never asks', async () => {
    setup.shared.teardownWorktree = [];
    setup.teardownWorktree = ['rm -f .dev.pid'];
    expect(await resolveWorktreeTeardownCommands(project)).toEqual(['rm -f .dev.pid']);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
  });

  test('teardown nobody started by hand never asks: untrusted shared commands reject, trusted ones run', async () => {
    await expect(resolveWorktreeTeardownCommands(project, { ask: false })).rejects.toThrow('not trusted yet');
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();

    setup.trust.trusted = true;
    expect(await resolveWorktreeTeardownCommands(project, { ask: false })).toEqual(['docker compose down', 'rm -f .dev.pid']);
    expect(getSharedTrustConfirmationSnapshot()).toBeNull();
  });

  test('teardown rejects when the setup cannot be read, so the removal stops', async () => {
    readFails = true;
    await expect(resolveWorktreeTeardownCommands(project)).rejects.toThrow('HTTP 500');
  });

  test('reset forgets the recorded answer', async () => {
    await resetSharedSetupTrust(project);
    expect(patches).toEqual([{ sharedTrustHash: null }]);
  });
});
