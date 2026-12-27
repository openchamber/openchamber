import { ensureChatsRootDirectory } from '@/lib/chatDirectories';
import { afterEach, beforeEach, describe, expect, spyOn, test } from 'bun:test';
import * as gitHttp from '@/lib/gitApiHttp';
import { opencodeClient } from '@/lib/opencode/client';
import { isWaitingSteer } from '@/lib/opencode/model';
import { useProjectsStore } from '@/stores/useProjectsStore';
import { useDirectoryStore } from '@/stores/useDirectoryStore';
import { useSessionWorktreeStore } from './session-worktree-store';
import { vscodeFileAttachment } from './input-store';
import { expandSlashCommandGoalObjective, materializeOpenDraftSession, resolveSendSelection, routeMessage, useSessionUIStore } from './session-ui-store';
import { ChildStoreManager } from './child-store';
import { getAllSyncSessions, setSyncRefs } from './sync-refs';
import { revertToMessage, setActionRefs, setOptimisticRefs } from './session-actions';
import { useSkillsStore } from '@/stores/useSkillsStore';
import { useSpaceArchivesStore } from '@/lib/spaces/space-archives';
import { useCommandsStore } from '@/stores/useCommandsStore';
import { useSessionGoalArmStore } from '@/stores/useSessionGoalArmStore';
import { useConfigStore } from '@/stores/useConfigStore';
import { useSelectionStore } from './selection-store';
import { getRuntimeApiBaseUrl, getRuntimeKey, initializeRuntimeEndpoint, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { getDeferredSafeStorage } from '@/stores/utils/safeStorage';
import { CHAT_DRAFT_PROJECT_ID } from '@/lib/chatDirectories';
import { useSessionDisplayStore } from '@/stores/useSessionDisplayStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
import { isSessionUnread } from './session-unread';
import { useUIStore } from '@/stores/useUIStore';
import { createContextPart } from '@/lib/messages/contextParts';
import { useSpacesStore } from '@/lib/spaces/spaces-store';
import { subscribeSpaceSessionProject } from './space-session-project';

/**
 * Unit tests for session worktree routing through the authoritative store.
 *
 * These tests verify that session-worktree-store is properly integrated as the
 * authoritative holder of session↔worktree attachments, and that session-ui-store
 * routes through it for switching and creation flows.
 *
 * Note: Full integration tests for setCurrentSession require runtime mocking.
 * These tests focus on the contract layer: that setAttachment/getAttachment work
 * correctly and that the contract helpers produce correct results.
 */

// A send compares its selection with the server's session record. Unless a
// test says otherwise, the server holds what the sync store holds.
let serverSessionRead;
beforeEach(() => {
  serverSessionRead = spyOn(opencodeClient, 'getSession').mockImplementation(async (id) => (
    getAllSyncSessions().find((session) => session.id === id) ?? { id }
  ));
});
afterEach(() => serverSessionRead.mockRestore());

// The client decides the model and agent writes inside its send order; a stub
// does the same and keeps the result on the call it records.
const withResolvedSelection = async (params) => Object.assign(params, await params.resolveSelection?.());

describe('session-worktree-store worktree routing', () => {
  beforeEach(() => {
    // Clear all attachments before each test
    const store = useSessionWorktreeStore.getState();
    const attachments = store.attachments;
    for (const sessionId of attachments.keys()) {
      store.clearAttachment(sessionId);
    }
    useSessionUIStore.setState({ currentSessionId: null, worktreeMetadata: new Map() });
  });

  test('getDirectoryForSession prefers authoritative attachment cwd over sync fallback', () => {
    useSessionWorktreeStore.getState().setAttachment('session-dir', {
      worktreeRoot: '/repo/worktrees/feat-a',
      cwd: '/repo/worktrees/feat-a/src',
      branch: 'feat-a',
      headState: 'branch',
      worktreeStatus: 'ready',
      worktreeSource: 'existing',
      legacy: false,
      degraded: false,
    });

    expect(useSessionUIStore.getState().getDirectoryForSession('session-dir')).toBe('/repo/worktrees/feat-a/src');
  });

  test('getDirectoryForSession falls back to authoritative worktreeRoot when attachment is degraded', () => {
    useSessionWorktreeStore.getState().setAttachment('session-dir', {
      worktreeRoot: '/repo/worktrees/feat-a',
      cwd: '/tmp/outside',
      branch: 'feat-a',
      headState: 'branch',
      worktreeStatus: 'invalid',
      worktreeSource: 'existing',
      legacy: false,
      degraded: true,
    });

    expect(useSessionUIStore.getState().getDirectoryForSession('session-dir')).toBe('/repo/worktrees/feat-a');
  });

  test('setCurrentSession uses canonical cwd when valid', () => {
    const store = useSessionWorktreeStore.getState();

    // Simulate: session has valid worktree metadata with cwd inside worktreeRoot
    store.setAttachment('session-1', {
      worktreeRoot: '/repo/worktrees/feat-a',
      cwd: '/repo/worktrees/feat-a/src',
      branch: 'feat-a',
      headState: 'branch',
      worktreeStatus: 'ready',
      worktreeSource: 'existing',
      legacy: false,
      degraded: false,
    });

    const attachment = store.getAttachment('session-1');
    expect(attachment).toBeDefined();
    expect(attachment.cwd).toBe('/repo/worktrees/feat-a/src');
    expect(attachment.worktreeRoot).toBe('/repo/worktrees/feat-a');
    expect(attachment.degraded).toBe(false);
    expect(attachment.worktreeStatus).toBe('ready');
  });

  test('setCurrentSession falls back to worktreeRoot when cwd is degraded', () => {
    const store = useSessionWorktreeStore.getState();

    // Simulate: cwd is outside worktreeRoot (degraded)
    store.setAttachment('session-2', {
      worktreeRoot: '/repo/worktrees/feat-a',
      cwd: '/repo/worktrees/feat-a', // same as worktreeRoot means not degraded for this case
      branch: 'feat-a',
      headState: 'branch',
      worktreeStatus: 'ready',
      worktreeSource: 'existing',
      legacy: false,
      degraded: true, // marked degraded because cwd was resolved from invalid state
    });

    const attachment = store.getAttachment('session-2');
    expect(attachment).toBeDefined();
    expect(attachment.degraded).toBe(true);
    // cwd should equal worktreeRoot when degraded (fallback)
    expect(attachment.cwd).toBe(attachment.worktreeRoot);
  });

  test('isolated session initializes created-for-session attachment', () => {
    const store = useSessionWorktreeStore.getState();

    // Simulate: isolated worktree session created for a specific branch
    store.setAttachment('session-isolated', {
      worktreeRoot: '/repo/worktrees/feature-xyz',
      cwd: '/repo/worktrees/feature-xyz',
      branch: 'feature-xyz',
      headState: 'branch',
      worktreeStatus: 'ready',
      worktreeSource: 'created-for-session',
      legacy: false,
      degraded: false,
    });

    const attachment = store.getAttachment('session-isolated');
    expect(attachment).toBeDefined();
    expect(attachment.worktreeSource).toBe('created-for-session');
    expect(attachment.worktreeStatus).toBe('ready');
    expect(attachment.legacy).toBe(false);
  });

  test('legacy session upgrades when runtime canonicalization recovers a worktree', () => {
    const store = useSessionWorktreeStore.getState();

    // Simulate: session without metadata (legacy) gets upgraded via runtime resolution
    // Initially no attachment
    let attachment = store.getAttachment('session-legacy');
    expect(attachment).toBeUndefined();

    // Runtime canonicalization resolves it to a worktree
    store.setAttachment('session-legacy', {
      worktreeRoot: '/repo/worktrees/recovered',
      cwd: '/repo/worktrees/recovered',
      branch: 'recovered',
      headState: 'branch',
      worktreeStatus: 'ready',
      worktreeSource: 'existing',
      legacy: false, // upgraded from legacy=true to false
      degraded: false,
    });

    attachment = store.getAttachment('session-legacy');
    expect(attachment).toBeDefined();
    expect(attachment.legacy).toBe(false);
    expect(attachment.worktreeRoot).toBe('/repo/worktrees/recovered');
  });

  test('missing worktree session has missing status', () => {
    const store = useSessionWorktreeStore.getState();

    // Simulate: session whose worktree was deleted
    store.setAttachment('session-missing', {
      worktreeRoot: null,
      cwd: null,
      branch: null,
      headState: 'branch',
      worktreeStatus: 'missing',
      worktreeSource: null,
      legacy: false,
      degraded: true,
    });

    const attachment = store.getAttachment('session-missing');
    expect(attachment).toBeDefined();
    expect(attachment.worktreeStatus).toBe('missing');
    expect(attachment.degraded).toBe(true);
  });

  test('not-a-repo session has correct status', () => {
    const store = useSessionWorktreeStore.getState();

    // Simulate: session opened in a directory that is not a git repo
    store.setAttachment('session-not-repo', {
      worktreeRoot: null,
      cwd: '/tmp/not-a-repo',
      branch: null,
      headState: 'detached',
      worktreeStatus: 'not-a-repo',
      worktreeSource: null,
      legacy: false,
      degraded: true,
    });

    const attachment = store.getAttachment('session-not-repo');
    expect(attachment).toBeDefined();
    expect(attachment.worktreeStatus).toBe('not-a-repo');
  });
});

describe('draft materialization transition identity', () => {
  const projectsBefore = useProjectsStore.getState().projects;
  beforeEach(() => {
    useProjectsStore.setState({ projects: [{ id: 'alpha', path: '/projects/alpha' }] });
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      materializedDraftSessionId: null,
      newSessionDraft: { open: true, target: 'project', directoryOverride: '/projects/alpha' },
    });
  });
  afterEach(() => useProjectsStore.setState({ projects: projectsBefore }));

  test('marks and consumes only the submitted draft session', () => {
    useSessionUIStore.getState().setCurrentSession(
      'session-created',
      '/projects/alpha',
      { transition: 'submitted-draft' },
    );

    expect(useSessionUIStore.getState().materializedDraftSessionId).toBe('session-created');

    useSessionUIStore.getState().clearMaterializedDraftSession('another-session');
    expect(useSessionUIStore.getState().materializedDraftSessionId).toBe('session-created');

    useSessionUIStore.getState().clearMaterializedDraftSession('session-created');
    expect(useSessionUIStore.getState().materializedDraftSessionId).toBeNull();
  });

  test('clears the marker when navigating from a draft to an existing session', () => {
    useSessionUIStore.getState().setCurrentSession(
      'session-created',
      '/projects/alpha',
      { transition: 'submitted-draft' },
    );
    useSessionUIStore.setState({
      newSessionDraft: { open: true, target: 'project', directoryOverride: '/projects/alpha' },
    });
    useSessionUIStore.getState().setCurrentSession('session-existing', '/projects/alpha');

    expect(useSessionUIStore.getState().materializedDraftSessionId).toBeNull();
  });
});

describe('routeMessage directory scoping', () => {
  test('runs sends in the provided session directory', async () => {
    // The session directory travels as an explicit request param (not via
    // client-wide directory scoping), so concurrent sends can't cross-talk.
    const calls = [];
    const originalShellSession = opencodeClient.shellSession;

    opencodeClient.shellSession = async (params) => {
      calls.push(params);
      return { info: {}, parts: [] };
    };

    try {
      await routeMessage({
        sessionId: 'session-a',
        directory: '/session/project',
        content: 'pwd',
        providerID: 'provider-a',
        modelID: 'model-a',
        inputMode: 'shell',
      });
    } finally {
      opencodeClient.shellSession = originalShellSession;
    }

    expect(calls).toHaveLength(1);
    expect(calls[0].sessionId).toBe('session-a');
    expect(calls[0].directory).toBe('/session/project');
  });

  // OpenCode records a shell command past a staged revert's boundary, where the
  // next prompt's commit deletes it (#6319).
  test('commits a staged revert before running a shell command, and only then', async () => {
    const childStores = new ChildStoreManager();
    const store = childStores.ensureChild('/session/project', { bootstrap: false });
    setActionRefs(childStores, () => '/session/project');
    const requests = [];
    let committed = () => undefined;
    const commit = spyOn(opencodeClient, 'commitRevert').mockImplementation((sessionId, directory) => new Promise((resolve) => {
      committed = () => { requests.push(['committed', sessionId, directory]); resolve(); };
    }));
    const shell = spyOn(opencodeClient, 'shellSession').mockImplementation(async (params) => { requests.push(['shell', params.sessionId]); return 'msg'; });
    const runShell = () => routeMessage({ sessionId: 'session-a', directory: '/session/project', content: 'pwd', providerID: 'provider-a', modelID: 'model-a', inputMode: 'shell' });
    try {
      store.setState({ session: [{ id: 'session-a', revert: { messageID: 'msg_reverted' } }] });
      const staged = runShell();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(requests).toEqual([]);
      committed();
      await staged;
      store.setState({ session: [{ id: 'session-a' }] });
      await runShell();
    } finally {
      commit.mockRestore();
      shell.mockRestore();
      setActionRefs(new ChildStoreManager(), () => '');
    }

    expect(requests).toEqual([['committed', 'session-a', '/session/project'], ['shell', 'session-a'], ['shell', 'session-a']]);
  });

  test('admits later input after committing a revert while the shell is still running', async () => {
    const childStores = new ChildStoreManager();
    const store = childStores.ensureChild('/session/project', { bootstrap: false });
    setActionRefs(childStores, () => '/session/project');
    store.setState({ session: [{ id: 'session-long-shell', revert: { messageID: 'msg_reverted' } }] });
    let releaseShell = () => {};
    const shellGate = new Promise((resolve) => { releaseShell = resolve; });
    const admitted = [];
    const commit = spyOn(opencodeClient, 'commitRevert').mockImplementation(async () => {
      store.setState({ session: [{ id: 'session-long-shell' }] });
    });
    const shell = spyOn(opencodeClient, 'shellSession').mockImplementation(async (params) => {
      admitted.push(params.command);
      if (params.command === 'long-running') await shellGate;
      return 'msg';
    });
    const runShell = (content) => routeMessage({ sessionId: 'session-long-shell', directory: '/session/project', content, providerID: 'provider-a', modelID: 'model-a', inputMode: 'shell' });
    try {
      const first = runShell('long-running');
      await new Promise((resolve) => setTimeout(resolve, 10));
      const second = runShell('next');
      await new Promise((resolve) => setTimeout(resolve, 10));
      const admittedBeforeExit = [...admitted];
      releaseShell();
      await Promise.all([first, second]);
      expect(admittedBeforeExit).toEqual(['long-running', 'next']);
    } finally {
      releaseShell();
      commit.mockRestore();
      shell.mockRestore();
      setActionRefs(new ChildStoreManager(), () => '');
    }
  });
});

describe('resolveSendSelection thinking level', () => {
  const DIRECTORY = '/repo/variant';
  const MODEL = { providerID: 'openai', id: 'gpt-5.6-luna' };
  const seedSession = (model) => {
    const childStores = new ChildStoreManager();
    childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({ session: [{ id: 'ses_variant', model }] });
    setSyncRefs({}, childStores, DIRECTORY);
  };
  afterEach(() => {
    setSyncRefs({}, new ChildStoreManager(), '');
  });
  const desire = (variant) => resolveSendSelection('ses_variant', DIRECTORY, { providerID: 'openai', modelID: MODEL.id, variant });

  // An explicit Default is `null` in UI state; OpenCode rejects a null
  // variant, so it has to switch the session off its effort without one.
  test('Default on a session with an effort switches it to the model without a variant', async () => {
    seedSession({ ...MODEL, variant: 'high' });
    expect((await desire(null)).model).toEqual(MODEL);
  });

  test('Default on a session without an effort sends no switch', async () => {
    seedSession(MODEL);
    expect((await desire(null)).model).toBeUndefined();
    expect((await desire(undefined)).model).toBeUndefined();
  });

  // OpenCode records a switch without a variant as variant "default"; reading
  // that back as a difference would switch again before every prompt.
  test('Default on a session OpenCode recorded as "default" sends no switch', async () => {
    seedSession({ ...MODEL, variant: 'default' });
    expect((await desire(null)).model).toBeUndefined();
    expect((await desire(undefined)).model).toBeUndefined();
    expect((await desire('high')).model).toEqual({ ...MODEL, variant: 'high' });
  });

  test('a chosen effort switches only when it differs', async () => {
    seedSession({ ...MODEL, variant: 'high' });
    expect((await desire('high')).model).toBeUndefined();
    expect((await desire('low')).model).toEqual({ ...MODEL, variant: 'low' });
  });
});

describe('routeMessage agent the folder lacks (#5522)', () => {
  const DIRECTORY = '/repo/agent-check';
  const agent = (id) => ({ id, name: id, displayName: id, mode: 'primary' });
  let previousConfig;
  let getSession;

  beforeEach(() => {
    getSession = spyOn(opencodeClient, 'getSession').mockResolvedValue({ agent: 'stock' });
    previousConfig = useConfigStore.getState();
    const childStores = new ChildStoreManager();
    childStores.ensureChild(DIRECTORY, { bootstrap: false }).setState({
      session: [{ id: 'ses_stuck', agent: 'stock', model: { providerID: 'provider-a', id: 'model-a' } }],
    });
    setSyncRefs({}, childStores, DIRECTORY);
  });

  afterEach(() => {
    getSession.mockRestore();
    useConfigStore.setState(previousConfig, true);
    setSyncRefs({}, new ChildStoreManager(), '');
  });

  const sendCommandWith = async (catalog) => {
    useConfigStore.setState({
      activeDirectoryKey: '/elsewhere',
      directoryScoped: { [DIRECTORY]: { ...catalog, providers: [], agentModelSelections: {}, defaultProviders: {}, selectedProviderId: '', currentProviderId: '', currentModelId: '' } },
    });
    const calls = [];
    const originalListCommands = opencodeClient.listCommands;
    const originalSendCommand = opencodeClient.sendCommand;
    opencodeClient.listCommands = async () => [{ name: 'agent-check-test' }];
    opencodeClient.sendCommand = async (params) => {
      calls.push(await withResolvedSelection(params));
    };
    try {
      await routeMessage({
        sessionId: 'ses_stuck',
        directory: DIRECTORY,
        content: '/agent-check-test',
        providerID: 'provider-a',
        modelID: 'model-a',
        agent: 'stock',
      });
    } finally {
      opencodeClient.listCommands = originalListCommands;
      opencodeClient.sendCommand = originalSendCommand;
    }
    return calls[0];
  };

  test('a session already on an agent the loaded catalog lacks sends it for the check', async () => {
    const call = await sendCommandWith({ agents: [agent('build'), agent('plan')], agentsLoaded: true });
    expect(call.agent).toBe('stock');
  });

  test('no switch travels while the catalog lists the agent or has not loaded', async () => {
    expect((await sendCommandWith({ agents: [agent('stock')], agentsLoaded: true })).agent).toBeUndefined();
    expect((await sendCommandWith({ agents: [], agentsLoaded: false })).agent).toBeUndefined();
  });
});

describe('routeMessage inline skills', () => {
  test('the command route names inline skills in an instruction after the attached context', async () => {
    const calls = [];
    const originalListCommands = opencodeClient.listCommands;
    const originalSendCommand = opencodeClient.sendCommand;
    opencodeClient.listCommands = async () => [{ name: 'review-skills-test' }];
    opencodeClient.sendCommand = async (params) => {
      calls.push(params);
    };

    try {
      await routeMessage({
        sessionId: 'session-a',
        directory: '/session/project',
        content: '/review-skills-test with /deploy',
        providerID: 'provider-a',
        modelID: 'model-a',
        additionalParts: [{ text: 'quoted code', synthetic: true }],
        skills: { names: ['deploy'], instructionFor: (names) => `use: ${names.join(',')}` },
      });
    } finally {
      opencodeClient.listCommands = originalListCommands;
      opencodeClient.sendCommand = originalSendCommand;
    }

    expect(calls).toHaveLength(1);
    expect(calls[0].context.map((item) => item.text)).toEqual(['quoted code', 'use: deploy']);
  });
});

describe('sendMessage captured target', () => {
  let originalSendMessage;
  let originalGetSession;
  let originalFetch;
  const calls = [];

  beforeEach(() => {
    calls.length = 0;
    const childStore = {
      getState: () => ({ session: [], message: {}, part: {}, session_status: {} }),
      setState: () => {},
    };
    const childStores = {
      children: new Map(),
      ensureChild: () => childStore,
      getChild: () => childStore,
    };
    setActionRefs(childStores, () => '/current/project');
    setOptimisticRefs(() => {}, () => {});
    useConfigStore.setState({ isConnected: true });
    useSessionUIStore.setState({
      currentSessionId: 'session-current',
      currentSessionDirectory: '/current/project',
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
    });

    originalSendMessage = opencodeClient.sendMessage;
    originalGetSession = opencodeClient.getSession;
    opencodeClient.getSession = async () => ({ agent: 'build' });
    originalFetch = globalThis.fetch;
    globalThis.fetch = async (input) => {
      const url = input?.href ?? input?.url ?? String(input);
      if (url.includes('/api/config/settings')) {
        return Response.json({ responseStyleEnabled: true, responseStylePreset: 'concise' });
      }
      return Response.json({});
    };
    opencodeClient.sendMessage = async (params) => {
      calls.push(params);
      return 'msg';
    };
  });

  afterEach(() => {
    opencodeClient.sendMessage = originalSendMessage;
    opencodeClient.getSession = originalGetSession;
    globalThis.fetch = originalFetch;
  });

  const sendToTarget = (target) => useSessionUIStore.getState().sendMessage(
    'queued message',
    'provider-a',
    'model-a',
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    'normal',
    { target },
  );

  test('uses the target captured before the active session changes', async () => {
    await sendToTarget({
      runtimeKey: getRuntimeKey(),
      sessionId: 'session-captured',
      directory: '/captured/project',
    });

    expect(calls).toHaveLength(1);
    expect(calls[0].runtimeKey).toBe(getRuntimeKey());
    expect(calls[0].id).toBe('session-captured');
    expect(calls[0].directory).toBe('/captured/project');
  });

  test('uses the VS Code file size for direct video and keeps an unknown-size reference path-only', async () => {
    const previous = useConfigStore.getState().getModelMetadata;
    useConfigStore.setState({ getModelMetadata: (providerId, id) => ({ providerId, id, modalities: { input: ['text', 'video'] } }) });
    try {
      const attachments = [
        vscodeFileAttachment('a', '/repo/known.mp4', 'known.mp4', 20 * 1024 * 1024),
        vscodeFileAttachment('b', '/repo/unknown.mp4', 'unknown.mp4', 0),
      ];
      await useSessionUIStore.getState().sendMessage('Watch', 'google', 'gemini', undefined, attachments);
      const [video, copy, path] = calls[0].files;
      expect(calls[0].files).toHaveLength(3);
      expect(video.url).toBe('file:///repo/known.mp4');
      expect(atob(copy.url.split(',')[1])).toContain('20971520 bytes');
      expect(atob(path.url.split(',')[1])).toContain('unknown.mp4');
    } finally {
      useConfigStore.setState({ getModelMetadata: previous });
    }
  });

  // The send path defers a waiting question only after a plain prompt reached its session (#5391).
  test('reports the route the send took and the session it went to', async () => {
    const target = { runtimeKey: getRuntimeKey(), sessionId: 'session-captured', directory: '/captured/project' };
    const send = async (content, inputMode = 'normal') => {
      let sent;
      await useSessionUIStore.getState().sendMessage(
        content, 'provider-a', 'model-a', undefined, undefined, undefined, undefined, undefined, inputMode, { target, onSent: (route) => { sent = route; } },
      );
      return sent;
    };
    const listCommands = spyOn(opencodeClient, 'listCommands').mockImplementation(async () => [{ name: 'goal-route-test' }]);
    const sendCommand = spyOn(opencodeClient, 'sendCommand').mockImplementation(async () => {});
    const shellSession = spyOn(opencodeClient, 'shellSession').mockImplementation(async () => 'msg');
    try {
      expect(await send('hello')).toEqual({ route: 'prompt', sessionId: 'session-captured' });
      expect(await send('/goal-route-test pause')).toEqual({ route: 'command', sessionId: 'session-captured' });
      expect(await send('pwd', 'shell')).toEqual({ route: 'shell', sessionId: 'session-captured' });
      expect([calls.length, sendCommand.mock.calls.length, shellSession.mock.calls.length]).toEqual([1, 1, 1]);
    } finally {
      listCommands.mockRestore();
      sendCommand.mockRestore();
      shellSession.mockRestore();
    }
  });

  test('does not send a captured target through a different runtime', async () => {
    let error = null;
    try {
      await sendToTarget({
        runtimeKey: `${getRuntimeKey()}-stale`,
        sessionId: 'session-captured',
        directory: '/captured/project',
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toContain('runtime changed');
    expect(calls).toHaveLength(0);
  });

  const sendWithEffort = (variant, recordEffort) => useSessionUIStore.getState().sendMessage(
    'message',
    'provider-a',
    'model-a',
    undefined,
    undefined,
    undefined,
    undefined,
    variant,
    'normal',
    {
      target: { runtimeKey: getRuntimeKey(), sessionId: 'session-captured', directory: '/captured/project' },
      recordEffort,
    },
  );

  test('records the level a composer send carried', async () => {
    useUIStore.setState({ lastUsedEfforts: {} });

    await sendWithEffort('high', true);

    expect(useUIStore.getState().lastUsedEfforts).toEqual({ 'provider-a/model-a': 'high' });
  });

  test('records an explicit Default as a real choice', async () => {
    useUIStore.setState({ lastUsedEfforts: {} });

    await sendWithEffort(null, true);

    expect(useUIStore.getState().lastUsedEfforts).toEqual({ 'provider-a/model-a': null });
  });

  test('background and queued sends leave the remembered level alone', async () => {
    useUIStore.setState({ lastUsedEfforts: { 'provider-a/model-a': 'low' } });

    await sendWithEffort('high', false);

    expect(useUIStore.getState().lastUsedEfforts).toEqual({ 'provider-a/model-a': 'low' });
  });

  test('a pending send preserves newer picker choices, including a return to the same value', async () => {
    const { rememberEffort } = await import('../lib/modelEfforts');
    for (const choices of [['high'], ['high', 'low']]) {
      rememberEffort('provider-a', 'model-a', 'low');
      let finish;
      let started;
      const pending = new Promise((resolve) => { started = resolve; });
      opencodeClient.sendMessage = () => new Promise((resolve) => {
        finish = resolve;
        started();
      });
      const sending = sendWithEffort(null, true);
      await pending;
      for (const choice of choices) rememberEffort('provider-a', 'model-a', choice);
      finish('msg');
      await sending;
      expect(useUIStore.getState().lastUsedEfforts['provider-a/model-a']).toBe(choices.at(-1));
    }
  });

  test.each([false, true])('a completed send cannot record effort after a runtime switch, round trip %s', async (roundTrip) => {
    const apiBaseUrl = getRuntimeApiBaseUrl();
    const runtimeKey = getRuntimeKey();
    useUIStore.setState({ lastUsedEfforts: { 'provider-a/model-a': 'low' } });
    let finish;
    let started;
    const pending = new Promise((resolve) => { started = resolve; });
    opencodeClient.sendMessage = () => new Promise((resolve) => {
      finish = resolve;
      started();
    });
    try {
      const sending = sendWithEffort(null, true);
      await pending;
      switchRuntimeEndpoint({ apiBaseUrl: 'https://effort-other.test', runtimeKey: 'effort-other' });
      if (roundTrip) switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
      finish('msg');
      await sending;
      expect(useUIStore.getState().lastUsedEfforts['provider-a/model-a']).toBe('low');
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
    }
  });

  test('a failed composer send preserves the last chosen level', async () => {
    useUIStore.setState({ lastUsedEfforts: { 'provider-a/model-a': 'low' } });
    opencodeClient.sendMessage = async () => { throw new Error('offline'); };

    await expect(sendWithEffort('high', true)).rejects.toThrow('offline');

    expect(useUIStore.getState().lastUsedEfforts).toEqual({ 'provider-a/model-a': 'low' });
  });

  const sendWithAgent = (agent, inputMode = 'normal') => useSessionUIStore.getState().sendMessage(
    'message',
    'provider-a',
    'model-a',
    agent,
    undefined,
    undefined,
    undefined,
    undefined,
    inputMode,
    { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-captured', directory: '/captured/project' } },
  );

  test('[issue-7456] a send that keeps the session model switches nothing and follows nothing', async () => {
    const selection = useSelectionStore.getState();
    selection.clearSessionSelections('session-captured');
    // Another client already moved the session to model-b.
    opencodeClient.getSession = async () => ({ agent: 'build', model: { providerID: 'provider-a', id: 'model-b' } });
    opencodeClient.sendMessage = async (params) => {
      calls.push(await withResolvedSelection(params));
      return 'msg';
    };
    const sendFromComposer = (keepSessionModel) => useSessionUIStore.getState().sendMessage(
      'message', 'provider-a', 'model-a', 'build', undefined, undefined, undefined, undefined, 'normal',
      { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-captured', directory: '/captured/project' }, keepSessionModel },
    );

    await sendFromComposer(true);
    expect(calls.at(-1).model).toBeUndefined();
    // The session's model stays the one this composer follows, so a later pick is not mistaken for a stale one.
    expect(useSelectionStore.getState().sessionFollowedModels.get('session-captured')).toBeUndefined();

    selection.pickSessionModel('session-captured', 'provider-a', 'model-a');
    await sendFromComposer(false);
    expect(calls.at(-1).model).toEqual({ providerID: 'provider-a', id: 'model-a' });
    expect(selection.getSessionModelPick('session-captured')).toBeNull();
  });

  test('the send that switches the session to a picked agent settles the pick; a failed one gives it back', async () => {
    const selection = useSelectionStore.getState();
    selection.clearSessionSelections('session-captured');
    selection.pickSessionAgent('session-captured', 'plan');

    opencodeClient.sendMessage = async () => { throw new Error('offline'); };
    await expect(sendWithAgent('plan')).rejects.toThrow('offline');
    expect(selection.getSessionAgentPick('session-captured')).toBe('plan');

    // Picking the session's own agent while a send is out is newer than the
    // send, so its failure does not bring the pick back.
    selection.followSessionAgent('session-captured', 'build');
    let fail;
    let out;
    const failing = new Promise((resolve) => { out = resolve; });
    opencodeClient.sendMessage = () => new Promise((_resolve, reject) => {
      fail = reject;
      out();
    });
    const failedSend = sendWithAgent('plan');
    await failing;
    selection.pickSessionAgent('session-captured', 'build');
    fail(new Error('offline'));
    await expect(failedSend).rejects.toThrow('offline');
    expect(selection.getSessionAgentPick('session-captured')).toBeNull();
    expect(selection.getSessionAgentSelection('session-captured')).toBe('build');
    selection.pickSessionAgent('session-captured', 'plan');

    opencodeClient.sendMessage = async (params) => {
      calls.push(params);
      return 'msg';
    };
    const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue(undefined);
    try {
      await sendWithAgent('plan', 'shell');
    } finally {
      shell.mockRestore();
    }
    expect(selection.getSessionAgentPick('session-captured')).toBe('plan');

    // Settled as the send leaves, so a switch another client makes while it
    // is out shows in the composer even if its events arrive merged.
    let finish;
    let started;
    const leaving = new Promise((resolve) => { started = resolve; });
    opencodeClient.sendMessage = async (params) => {
      calls.push(await withResolvedSelection(params));
      return new Promise((resolve) => {
        finish = resolve;
        started();
      });
    };
    const sending = sendWithAgent('plan');
    await leaving;
    expect(selection.getSessionAgentPick('session-captured')).toBeNull();
    expect(selection.followSessionAgent('session-captured', 'review')).toBe(true);
    finish('msg');
    await sending;
    expect(calls.at(-1).agent).toBe('plan');
    expect(selection.getSessionAgentSelection('session-captured')).toBe('review');
    selection.clearSessionSelections('session-captured');
  });

  test.each(['agent', 'model'])('a successful send preserves a followed %s round trip while it was out', async (field) => {
    const selection = useSelectionStore.getState();
    selection.clearSessionSelections('session-captured');
    selection.followSessionAgent('session-captured', 'build');
    selection.markSessionModelFollowed('session-captured', 'provider-a/original#');
    selection.pickSessionAgent('session-captured', 'plan');
    let finish;
    let started;
    const leaving = new Promise((resolve) => { started = resolve; });
    opencodeClient.sendMessage = () => new Promise((resolve) => {
      finish = resolve;
      started();
    });

    const sending = sendWithAgent('plan');
    await leaving;
    if (field === 'agent') {
      selection.followSessionAgent('session-captured', 'plan');
      selection.followSessionAgent('session-captured', 'build');
    } else {
      selection.markSessionModelFollowed('session-captured', 'provider-a/model-a#');
      selection.markSessionModelFollowed('session-captured', 'provider-a/original#');
    }
    finish('msg');
    await sending;

    expect(selection.getSessionAgentSelection('session-captured')).toBe(field === 'agent' ? 'build' : 'plan');
    expect(selection.isSessionModelSwitched('session-captured', field === 'model'
      ? 'provider-a/original#' : 'provider-a/model-a#')).toBe(false);
    selection.clearSessionSelections('session-captured');
  });

  test('a successful send preserves a model followed while it was out', async () => {
    const selection = useSelectionStore.getState();
    selection.clearSessionSelections('session-captured');
    selection.markSessionModelFollowed('session-captured', 'provider-a/original#');
    selection.pickSessionModel('session-captured', 'provider-a', 'model-a');
    let finish;
    let started;
    const leaving = new Promise((resolve) => { started = resolve; });
    opencodeClient.sendMessage = () => new Promise((resolve) => {
      finish = resolve;
      started();
    });

    const sending = sendWithAgent('plan');
    await leaving;
    selection.markSessionModelFollowed('session-captured', 'provider-b/external#high');
    finish('msg');
    await sending;

    expect(selection.getSessionModelPick('session-captured')).toBeNull();
    expect(selection.isSessionModelSwitched('session-captured', 'provider-b/external#high')).toBe(false);
    expect(selection.isSessionModelSwitched('session-captured', 'provider-a/model-a#')).toBe(true);
    expect(selection.getSessionAgentSelection('session-captured')).toBe('plan');
    selection.clearSessionSelections('session-captured');
  });

  test('only a successful model-carrying send consumes a live model pick', async () => {
    const selection = useSelectionStore.getState();
    selection.pickSessionModel('session-captured', 'provider-a', 'model-a');
    opencodeClient.sendMessage = async () => { throw new Error('offline'); };
    await expect(sendWithAgent('plan')).rejects.toThrow('offline');
    expect(selection.getSessionModelPick('session-captured')).toEqual({ providerId: 'provider-a', modelId: 'model-a' });
    const shell = spyOn(opencodeClient, 'shellSession').mockResolvedValue(undefined);
    try {
      await sendWithAgent('plan', 'shell');
      expect(selection.getSessionModelPick('session-captured')).not.toBeNull();
    } finally {
      shell.mockRestore();
    }
    opencodeClient.sendMessage = async () => 'msg';
    await sendWithAgent('plan');
    expect(selection.getSessionModelPick('session-captured')).toBeNull();
  });
});

describe('slash-command goal objectives', () => {
  test('expands every $ARGUMENTS reference from the authoritative command template', () => {
    expect(expandSlashCommandGoalObjective('/issue--to-pr LIN-123 --draft', [{
      name: 'issue--to-pr',
      template: 'Run the issue pipeline for $ARGUMENTS. Verify $ARGUMENTS is represented by the PR.',
    }])).toBe('Run the issue pipeline for LIN-123 --draft. Verify LIN-123 --draft is represented by the PR.');
  });

  test('keeps the invocation when the command template is unavailable', () => {
    expect(expandSlashCommandGoalObjective('/issue--to-pr LIN-123', [{ name: 'issue--to-pr' }]))
      .toBe('/issue--to-pr LIN-123');
  });

  test('matches OpenCode positional and implicit argument expansion', () => {
    expect(expandSlashCommandGoalObjective('/move "src old" dist extra', [{
      name: 'move',
      template: 'Move $1 to $2',
    }])).toBe('Move src old to dist extra');
    expect(expandSlashCommandGoalObjective('/review auth module', [{
      name: 'review',
      template: 'Review the requested scope.',
    }])).toBe('Review the requested scope.\n\nauth module');
  });

  test('expands a uniquely matched capitalization variant and keeps arguments unchanged', () => {
    expect(expandSlashCommandGoalObjective('/Issue--to-pr LIN-123 --Draft', [{
      name: 'issue--to-pr',
      template: 'Run the issue pipeline for $ARGUMENTS.',
    }])).toBe('Run the issue pipeline for LIN-123 --Draft.');
    expect(expandSlashCommandGoalObjective('/Move "Src Old" Dist Extra', [{
      name: 'move',
      template: 'Move $1 to $2',
    }])).toBe('Move Src Old to Dist Extra');
    // Only a space ends the command name; a newline keeps the text as typed.
    expect(expandSlashCommandGoalObjective('/Review\nAuth Module', [{
      name: 'review',
      template: 'Review the requested scope.',
    }])).toBe('/Review\nAuth Module');
    expect(expandSlashCommandGoalObjective('/Issue--to-pr LIN-123', [{ name: 'issue--to-pr' }]))
      .toBe('/issue--to-pr LIN-123');
    expect(expandSlashCommandGoalObjective('/Reflect Focus on Auth', [], [{ name: 'reflect' }]))
      .toBe('/reflect Focus on Auth');
  });

  test('prefers exact matches and refuses ambiguous or unknown slash text without rewriting', () => {
    const dualCommands = [
      { name: 'reflect', template: 'lower $ARGUMENTS' },
      { name: 'Reflect', template: 'upper $ARGUMENTS' },
    ];
    expect(expandSlashCommandGoalObjective('/reflect Auth', dualCommands)).toBe('lower Auth');
    expect(expandSlashCommandGoalObjective('/Reflect Auth', dualCommands)).toBe('upper Auth');
    expect(expandSlashCommandGoalObjective('/REFLECT Auth', dualCommands)).toBe('/REFLECT Auth');

    // Exact skill beats a case-insensitive command, and cross-kind case ambiguity does not expand.
    expect(expandSlashCommandGoalObjective(
      '/Reflect Auth',
      [{ name: 'reflect', template: 'cmd $ARGUMENTS' }],
      [{ name: 'Reflect' }],
    )).toBe('/Reflect Auth');
    expect(expandSlashCommandGoalObjective(
      '/REFLECT Auth',
      [{ name: 'reflect', template: 'cmd $ARGUMENTS' }],
      [{ name: 'Reflect' }],
    )).toBe('/REFLECT Auth');
    expect(expandSlashCommandGoalObjective('/Unknown Auth', dualCommands)).toBe('/Unknown Auth');
    expect(expandSlashCommandGoalObjective('/ reflect', dualCommands)).toBe('/ reflect');
  });
});

describe('runtime worktree topology', () => {
  test('resumes a pending start folder after A -> B -> A and rejects the old completion', async () => {
    const originalUI = useSessionUIStore.getState();
    const originalProjects = useProjectsStore.getState();
    const originalConfig = useConfigStore.getState();
    const originalDirectory = useDirectoryStore.getState();
    const originalRuntime = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
    const project = { id: 'runtime-folder-project', path: '/runtime-project/ai' };
    const root = '/runtime-worktree';
    const a = 'https://draft-a.test';
    const b = 'https://draft-b.test';
    const prefixResolvers = [];
    const prefixes = spyOn(gitHttp, 'resolveGitRepositoryPrefix').mockImplementation(() => new Promise((resolve) => prefixResolvers.push(resolve)));
    const validation = spyOn(gitHttp, 'validateWorktreeDirectory').mockImplementation(async (directory, worktreeRoot) => ({
      valid: true, insideWorktreeRoot: true, resolvedWorktreeRoot: worktreeRoot, resolvedCwd: directory,
    }));
    const fetch = spyOn(globalThis, 'fetch').mockImplementation(async () => new Response(null, { status: 404 }));
    const activated = [];
    const flush = async () => { await Bun.sleep(0); };
    try {
      initializeRuntimeEndpoint({ apiBaseUrl: a });
      useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
      useDirectoryStore.setState({ currentDirectory: root, homeDirectory: '/home', isHomeReady: true });
      useConfigStore.setState({ activateDirectory: async (directory) => { activated.push(directory); } });
      useSessionUIStore.setState({
        currentSessionId: null,
        newSessionDraft: { ...originalUI.newSessionDraft, open: false },
        availableWorktreesByProject: new Map([[project.path, [{ path: root, projectDirectory: project.path, branch: 'test', label: 'test' }]]]),
      });
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: root });
      const draftId = useSessionUIStore.getState().newSessionDraft.draftId;
      expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory).toEqual({ worktreeRoot: root, directory: null });
      expect(prefixResolvers).toHaveLength(1);
      useSessionUIStore.getState().prepareForRuntimeSwitch(a);
      switchRuntimeEndpoint({ apiBaseUrl: b });
      useSessionUIStore.getState().restoreForRuntimeSwitch(b, `url:${a}`);
      prefixResolvers[0]('ai');
      await flush();
      expect(activated).toEqual([]);
      useSessionUIStore.getState().prepareForRuntimeSwitch(b);
      switchRuntimeEndpoint({ apiBaseUrl: a });
      useSessionUIStore.getState().restoreForRuntimeSwitch(a, `url:${b}`);
      expect(useSessionUIStore.getState().newSessionDraft.draftId).toBe(draftId);
      expect(prefixResolvers).toHaveLength(2);
      expect(activated).toEqual([]);
      prefixResolvers[1]('ai');
      await flush();
      expect(useSessionUIStore.getState().newSessionDraft.worktreeStartDirectory).toEqual({ worktreeRoot: root, directory: `${root}/ai` });
      expect(activated).toEqual([`${root}/ai`]);
    } finally {
      for (const resolve of prefixResolvers) resolve('ai');
      await flush();
      prefixes.mockRestore();
      validation.mockRestore();
      switchRuntimeEndpoint(originalRuntime);
      fetch.mockRestore();
      useSessionUIStore.setState(originalUI);
      useProjectsStore.setState(originalProjects);
      useConfigStore.setState(originalConfig);
      useDirectoryStore.setState(originalDirectory);
    }
  });

  test('restores independent in-memory maps across A -> B -> A', () => {
    const topologyA = new Map([['/repo', [{ path: '/repo/a', branch: 'a' }]]]);
    const topologyB = new Map([['/repo', [{ path: '/repo/b', branch: 'b' }]]]);

    useSessionUIStore.setState({ availableWorktreesByProject: topologyA, availableWorktrees: topologyA.get('/repo') });
    useSessionUIStore.getState().prepareForRuntimeSwitch('runtime-a');
    useSessionUIStore.setState({ availableWorktreesByProject: topologyB, availableWorktrees: topologyB.get('/repo') });
    useSessionUIStore.getState().prepareForRuntimeSwitch('runtime-b');

    useSessionUIStore.getState().restoreForRuntimeSwitch('runtime-a');
    expect(useSessionUIStore.getState().availableWorktreesByProject.get('/repo')?.[0]?.path).toBe('/repo/a');

    useSessionUIStore.getState().restoreForRuntimeSwitch('runtime-b');
    expect(useSessionUIStore.getState().availableWorktreesByProject.get('/repo')?.[0]?.path).toBe('/repo/b');
  });
});

describe('working directory across a runtime switch', () => {
  const workOn = (directory) => {
    useDirectoryStore.setState({ currentDirectory: directory, homeDirectory: '/Users/me', isHomeReady: true });
    opencodeClient.setDirectory(directory);
  };
  const switchRuntime = (from, to) => {
    useSessionUIStore.getState().prepareForRuntimeSwitch(from);
    useSessionUIStore.getState().restoreForRuntimeSwitch(to, from);
  };
  const UNKNOWN = { currentDirectory: '/', homeDirectory: '/', isHomeReady: false };

  test('a directory used on one host is not carried into a host that remembers nothing', () => {
    workOn('/Users/me/switch-a');
    switchRuntime('host:switch-a', 'host:switch-b');

    expect(useDirectoryStore.getState()).toMatchObject(UNKNOWN);
    expect(opencodeClient.getDirectory()).toBeUndefined();

    // Leaving the second host before it named its home records nothing for it,
    // and the first host gets its own directory back.
    switchRuntime('host:switch-b', 'host:switch-a');
    expect(useDirectoryStore.getState().currentDirectory).toBe('/Users/me/switch-a');

    switchRuntime('host:switch-a', 'host:switch-b');
    expect(useDirectoryStore.getState()).toMatchObject(UNKNOWN);
  });

  test('a host whose home lookup failed still keeps and returns its own directory', () => {
    workOn('/home/f/project');
    switchRuntime('host:switch-f', 'host:switch-g');
    switchRuntime('host:switch-g', 'host:switch-f');
    // Back on the first host, which no longer answers: the directory is
    // restored, the home is not known.
    useDirectoryStore.setState({ homeDirectory: '/', isHomeReady: false });
    expect(useDirectoryStore.getState().currentDirectory).toBe('/home/f/project');

    switchRuntime('host:switch-f', 'host:switch-h');
    expect(useDirectoryStore.getState()).toMatchObject(UNKNOWN);
    expect(opencodeClient.getDirectory()).toBeUndefined();

    switchRuntime('host:switch-h', 'host:switch-f');
    expect(useDirectoryStore.getState().currentDirectory).toBe('/home/f/project');
  });

  test('a disconnect in between does not carry the directory to the next host', () => {
    workOn('/Users/me/switch-c');
    switchRuntime('host:switch-c', 'mobile-disconnected');
    expect(useDirectoryStore.getState()).toMatchObject(UNKNOWN);

    switchRuntime('mobile-disconnected', 'host:switch-d');
    expect(useDirectoryStore.getState()).toMatchObject(UNKNOWN);

    // Reconnecting to the host that was dropped brings its directory back.
    switchRuntime('host:switch-d', 'mobile-disconnected');
    switchRuntime('mobile-disconnected', 'host:switch-c');
    expect(useDirectoryStore.getState().currentDirectory).toBe('/Users/me/switch-c');
  });

  test('the directory this window started with stays for the first host it connects to', () => {
    // A cold launch that connects through a switch: no host was left behind.
    workOn('/Users/me/boot-directory');
    switchRuntime('mobile-disconnected', 'host:switch-e');

    expect(useDirectoryStore.getState()).toMatchObject({ currentDirectory: '/Users/me/boot-directory', isHomeReady: true });
  });

  test('a credential change on the same host leaves the directory alone', () => {
    workOn('/Users/me/same-host');
    switchRuntime('host:switch-i', 'host:switch-i');
    expect(useDirectoryStore.getState().currentDirectory).toBe('/Users/me/same-host');

    useDirectoryStore.setState(UNKNOWN);
    switchRuntime('host:switch-j', 'host:switch-j');
    expect(useDirectoryStore.getState()).toMatchObject(UNKNOWN);
  });
});

describe('openNewSessionDraft', () => {
  const projectA = { id: 'proj-a', path: '/projects/alpha', label: 'Alpha' };
  const projectB = { id: 'proj-b', path: '/projects/beta', label: 'Beta' };

  const DRAFT_TARGET_KEY = 'oc.chatInput.lastDraftTarget';

  beforeEach(() => {
    getDeferredSafeStorage().removeItem(DRAFT_TARGET_KEY);
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
      availableWorktreesByProject: new Map(),
    });
    useProjectsStore.setState({
      projects: [projectA, projectB],
      activeProjectId: projectA.id,
    });
    useDirectoryStore.getState().setDirectory(projectB.path, { showOverlay: false });
  });

  afterEach(() => {
    getDeferredSafeStorage().removeItem(DRAFT_TARGET_KEY);
  });

  test('leaves a reply that finishes behind a new draft unread until the session opens', async () => {
    const session = {
      id: 'ses_draft_unread',
      directory: projectB.path,
      projectID: projectB.id,
      title: 'Delayed reply',
      time: { created: 1, updated: 1 },
    };
    const { setCurrentSession, openNewSessionDraft, closeNewSessionDraft } = useSessionUIStore.getState();
    const { upsertSession, removeSessions } = useGlobalSessionsStore.getState();
    const viewSession = spyOn(opencodeClient, 'viewSession').mockResolvedValue(undefined);
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    Object.defineProperty(globalThis, 'document', { configurable: true, value: { hasFocus: () => true } });

    try {
      upsertSession(session);
      await setCurrentSession(session.id, session.directory);
      expect(useSessionUIStore.getState().currentSessionId).toBe(session.id);
      openNewSessionDraft();

      const idle = 2;
      upsertSession({ ...session, time: { ...session.time, updated: idle, idle } });
      expect(viewSession).not.toHaveBeenCalled();
      expect(isSessionUnread(useGlobalSessionsStore.getState().entityById.get(session.id))).toBe(true);

      await setCurrentSession(session.id, session.directory);
      expect(viewSession.mock.calls).toEqual([[session.id, idle, session.directory]]);
      expect(isSessionUnread(useGlobalSessionsStore.getState().entityById.get(session.id))).toBe(false);
    } finally {
      closeNewSessionDraft();
      await setCurrentSession(null);
      removeSessions([session.id]);
      viewSession.mockRestore();
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
      else Reflect.deleteProperty(globalThis, 'document');
    }
  });

  test('defaults an implicit draft to Chat when active project differs', () => {
    useSessionUIStore.getState().openNewSessionDraft();
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.open).toBe(true);
    expect(draft.target).toBe('chat');
    expect(draft.selectedProjectId).toBeNull();
    expect(draft.directoryOverride).toBeNull();
  });

  test('paints a project default before discovery and does not undo a later manual choice', async () => {
    const original = useConfigStore.getState();
    let finishActivation;
    const activation = new Promise((resolve) => { finishActivation = resolve; });
    useConfigStore.setState({
      activateDirectory: () => activation,
      providers: [], agents: [], settingsDefaultsLoaded: false,
      settingsDefaultModel: 'global/model', isConnected: false,
    });
    useProjectsStore.setState({ projects: [{ ...projectA, defaultModel: 'project/model', defaultVariant: 'high' }, projectB] });
    try {
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectA.id });
      expect(useConfigStore.getState().currentProviderId).toBe('project');
      expect(useConfigStore.getState().currentModelId).toBe('model');
      expect(useConfigStore.getState().currentVariant).toBe('high');
      useConfigStore.setState({ currentProviderId: 'manual', currentModelId: 'chosen', selectionSource: 'manual' });
      finishActivation();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(useConfigStore.getState().currentProviderId).toBe('manual');
      expect(useConfigStore.getState().currentModelId).toBe('chosen');
    } finally {
      finishActivation();
      useConfigStore.setState(original);
    }
  });

  test('paints the Chats default on a chat draft before discovery, and the project default on a project draft', () => {
    const original = useConfigStore.getState();
    useConfigStore.setState({
      activateDirectory: () => new Promise(() => {}),
      providers: [], agents: [], settingsDefaultsLoaded: false, isConnected: false,
      settingsDefaultModel: 'global/model', settingsDefaultAgent: 'build',
      chatsDefaultModel: 'chat/model', chatsDefaultVariant: 'high', chatsDefaultAgent: 'plan',
    });
    useProjectsStore.setState({ projects: [{ ...projectA, defaultModel: 'project/model' }, projectB] });
    try {
      useSessionUIStore.getState().openNewSessionDraft({ target: 'chat' });
      expect(useConfigStore.getState()).toMatchObject({ currentProviderId: 'chat', currentModelId: 'model', currentVariant: 'high', currentAgentName: 'plan' });
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectA.id });
      expect(useConfigStore.getState().currentProviderId).toBe('project');
      useSessionUIStore.getState().openNewSessionDraft({ target: 'chat' });
      expect(useConfigStore.getState()).toMatchObject({ currentProviderId: 'chat', currentModelId: 'model' });
    } finally {
      useConfigStore.setState(original);
    }
  });

  test('an old draft activation cannot replace a newer draft default', async () => {
    const original = useConfigStore.getState();
    let finishActivation;
    const activation = new Promise((resolve) => { finishActivation = resolve; });
    useConfigStore.setState({ activateDirectory: () => activation, providers: [], agents: [], isConnected: false });
    useProjectsStore.setState({ projects: [
      { ...projectA, defaultModel: 'alpha/model' },
      { ...projectB, defaultModel: 'beta/model' },
    ] });
    try {
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectA.id });
      useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectB.id });
      expect(useConfigStore.getState().currentProviderId).toBe('beta');
      finishActivation();
      await new Promise((resolve) => setTimeout(resolve, 0));
      expect(useConfigStore.getState().currentProviderId).toBe('beta');
    } finally {
      finishActivation();
      useConfigStore.setState(original);
    }
  });

  test('defaults an implicit draft to Chat when current directory is unmatched', () => {
    useDirectoryStore.getState().setDirectory('/external/worktree', { showOverlay: false });

    useSessionUIStore.getState().openNewSessionDraft();
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.open).toBe(true);
    expect(draft.selectedProjectId).toBeNull();
    expect(draft.target).toBe('chat');
    expect(draft.directoryOverride).toBeNull();
  });

  test('a deleted space\'s archive directory, current or forwarded as the override, opens a Chat draft, never a draft rooted in the archive', () => {
    const archiveDirectory = '/home/me/.config/openchamber/spaces/archive/a1b2c3d4e5f6';
    useSpaceArchivesStore.setState({ byDirectory: new Map([[archiveDirectory, { spaceId: 'a1b2c3d4e5f6', name: 'gone', projectDirectory: projectA.path, directory: archiveDirectory, archivedAt: 1 }]]) });
    try {
      // The "new chat" shortcut and the desktop menu forward the current directory, the archive's after its chat was open.
      useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: archiveDirectory });
      let draft = useSessionUIStore.getState().newSessionDraft;
      expect(draft.target).toBe('chat');
      expect(draft.directoryOverride).toBeNull();

      useDirectoryStore.getState().setDirectory(archiveDirectory, { showOverlay: false });
      useSessionUIStore.getState().openNewSessionDraft();
      draft = useSessionUIStore.getState().newSessionDraft;
      expect(draft.target).toBe('chat');
      expect(draft.directoryOverride).toBeNull();
    } finally {
      useSpaceArchivesStore.setState({ byDirectory: null });
    }
  });

  test('respects an explicit Chat target over a recorded project target', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );

    useSessionUIStore.getState().openNewSessionDraft({ target: 'chat' });
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.target).toBe('chat');
    expect(draft.selectedProjectId).toBeNull();
    expect(draft.directoryOverride).toBeNull();
  });

  test('prefers a live directory that matches a project over the recorded project target', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );
    useDirectoryStore.getState().setDirectory(projectB.path, { showOverlay: false });

    useSessionUIStore.getState().openNewSessionDraft();
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.target).toBe('project');
    expect(draft.selectedProjectId).toBe(projectB.id);
    expect(draft.directoryOverride).toBe(projectB.path);
  });

  test('keeps an unmatched live directory as Chat and leaves the recorded project target untouched', async () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );
    useDirectoryStore.getState().setDirectory('/external/worktree', { showOverlay: false });

    useSessionUIStore.getState().openNewSessionDraft();
    await Bun.sleep(0);

    const draft = useSessionUIStore.getState().newSessionDraft;
    expect(draft.target).toBe('chat');
    expect(draft.selectedProjectId).toBeNull();
    expect(draft.directoryOverride).toBeNull();
    expect(JSON.parse(getDeferredSafeStorage().getItem(DRAFT_TARGET_KEY))).toEqual({
      projectId: projectA.id,
      directory: projectA.path,
      target: 'project',
    });
  });

  test('keeps a Chat draft directory and target after delayed stale-directory recovery', async () => {
    const originalActivateDirectory = useConfigStore.getState().activateDirectory;
    const activatedDirectories = [];
    useDirectoryStore.getState().setDirectory('/external/worktree', { showOverlay: false });
    useConfigStore.setState({
      activateDirectory: async (directory) => {
        activatedDirectories.push(directory ?? null);
      },
    });

    try {
      useSessionUIStore.getState().openNewSessionDraft({ target: 'chat' });
      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
        target: 'chat',
        selectedProjectId: null,
        directoryOverride: null,
      });

      activatedDirectories.length = 0;
      await Bun.sleep(0);

      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
        target: 'chat',
        selectedProjectId: null,
        directoryOverride: null,
      });
      expect(JSON.parse(getDeferredSafeStorage().getItem(DRAFT_TARGET_KEY))).toEqual({
        projectId: null,
        directory: null,
        target: 'chat',
      });
      expect(activatedDirectories).toEqual([]);
    } finally {
      useConfigStore.setState({ activateDirectory: originalActivateDirectory });
    }
  });

  test('keeps a Chat draft that replaces a project draft while stale-directory recovery is pending', async () => {
    const originalGetDirectoryAvailability = opencodeClient.getDirectoryAvailability;
    const originalActivateDirectory = useConfigStore.getState().activateDirectory;
    const availabilityCalls = [];
    const availabilityResolvers = [];
    useConfigStore.setState({ activateDirectory: async () => {} });
    opencodeClient.getDirectoryAvailability = (directory) => {
      availabilityCalls.push(directory);
      return new Promise((resolve) => {
        availabilityResolvers.push(resolve);
      });
    };

    try {
      useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/external/worktree' });
      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
        target: 'project',
        directoryOverride: '/external/worktree',
      });
      expect(availabilityCalls).toEqual(['/external/worktree']);

      // The draft flips to Chat while the availability probe is still pending,
      // keeping the live directory recovery is probing. The earlier directory
      // re-checks still match it, so only the post-await target re-check can
      // stop recovery from rewriting this Chat draft as a repaired project.
      const replacedDraft = useSessionUIStore.getState().newSessionDraft;
      useSessionUIStore.setState({
        newSessionDraft: {
          ...replacedDraft,
          draftId: replacedDraft.draftId + 1,
          target: 'chat',
          selectedProjectId: CHAT_DRAFT_PROJECT_ID,
        },
      });
      const persistedTargetBeforeResolution = getDeferredSafeStorage().getItem(DRAFT_TARGET_KEY);

      availabilityResolvers[0]('missing');
      await Bun.sleep(0);

      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
        target: 'chat',
        selectedProjectId: CHAT_DRAFT_PROJECT_ID,
        directoryOverride: '/external/worktree',
      });
      expect(getDeferredSafeStorage().getItem(DRAFT_TARGET_KEY)).toBe(persistedTargetBeforeResolution);
    } finally {
      opencodeClient.getDirectoryAvailability = originalGetDirectoryAvailability;
      useConfigStore.setState({ activateDirectory: originalActivateDirectory });
    }
  });

  test('restores the recorded project target when no live directory is set', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );
    useDirectoryStore.setState({ currentDirectory: '' });

    useSessionUIStore.getState().openNewSessionDraft();
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.target).toBe('project');
    expect(draft.selectedProjectId).toBe(projectA.id);
    expect(draft.directoryOverride).toBe(projectA.path);
  });

  test('repairs a stale persisted project directory through recovery', async () => {
    const originalGetDirectoryAvailability = opencodeClient.getDirectoryAvailability;
    const originalActivateDirectory = useConfigStore.getState().activateDirectory;
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: '/deleted/worktree', target: 'project' }),
    );
    useDirectoryStore.setState({ currentDirectory: '' });
    useConfigStore.setState({ activateDirectory: async () => {} });
    opencodeClient.getDirectoryAvailability = async () => 'missing';

    try {
      useSessionUIStore.getState().openNewSessionDraft();
      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
        target: 'project',
        selectedProjectId: projectA.id,
        directoryOverride: '/deleted/worktree',
      });

      await Bun.sleep(0);

      expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
        target: 'project',
        selectedProjectId: projectA.id,
        directoryOverride: projectA.path,
      });
    } finally {
      opencodeClient.getDirectoryAvailability = originalGetDirectoryAvailability;
      useConfigStore.setState({ activateDirectory: originalActivateDirectory });
    }
  });

  test('leaves an automatic draft on the recorded project when the live directory is unmatched', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );
    useDirectoryStore.getState().setDirectory('/external/worktree', { showOverlay: false });

    useSessionUIStore.getState().openNewSessionDraft({ automatic: true });
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.target).toBe('project');
    expect(draft.selectedProjectId).toBeNull();
    expect(draft.directoryOverride).toBe('/external/worktree');
  });

  test('respects explicit directoryOverride over active project', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );

    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/projects/beta/src' });
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.open).toBe(true);
    expect(draft.target).toBe('project');
    expect(draft.selectedProjectId).toBe(projectB.id);
    expect(draft.directoryOverride).toBe('/projects/beta/src');
  });

  test('respects explicit selectedProjectId over active project', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectA.id, directory: projectA.path, target: 'project' }),
    );

    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectB.id });
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.open).toBe(true);
    expect(draft.target).toBe('project');
    expect(draft.selectedProjectId).toBe(projectB.id);
    expect(draft.directoryOverride).toBe(projectB.path);
  });

  test('reopens an implicit draft on the project the target selector was last set to', () => {
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectB.id });
    useSessionUIStore.getState().closeNewSessionDraft();
    // A chat session leaves its managed scratch directory current; the project
    // to reopen on can only come from the recorded target.
    useDirectoryStore.getState().setDirectory(
      '/Users/tester/.config/openchamber/chats/ses_chat',
      { showOverlay: false },
    );

    useSessionUIStore.getState().openNewSessionDraft();
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.target).toBe('project');
    expect(draft.selectedProjectId).toBe(projectB.id);
    expect(draft.directoryOverride).toBe(projectB.path);
  });

  test('setNewSessionDraftTarget records Chat, so the next implicit draft opens on Chat', () => {
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: projectB.id });
    useSessionUIStore.getState().setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID });
    useSessionUIStore.getState().closeNewSessionDraft();

    useSessionUIStore.getState().openNewSessionDraft();

    expect(useSessionUIStore.getState().newSessionDraft.target).toBe('chat');
  });

  test('keeps the Chat default for a record written before the target was stored', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectB.id, directory: projectB.path }),
    );

    useSessionUIStore.getState().openNewSessionDraft();

    expect(useSessionUIStore.getState().newSessionDraft.target).toBe('chat');
  });

  test('a chat scratch directory forwarded as override opens a chat draft', () => {
    // "New session in the current directory" callers forward the current
    // session's directory even when that session is a chat; its scratch
    // directory names no project.
    useSessionUIStore.getState().openNewSessionDraft({
      directoryOverride: '/Users/tester/.config/openchamber/chats/ses_chat',
    });
    const draft = useSessionUIStore.getState().newSessionDraft;

    expect(draft.target).toBe('chat');
    expect(draft.directoryOverride).toBeNull();
  });

  test('a chat scratch override opens Chat even when the recorded target is a project', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: projectB.id, directory: projectB.path, target: 'project' }),
    );

    useSessionUIStore.getState().openNewSessionDraft({
      directoryOverride: '/Users/tester/.config/openchamber/chats/ses_chat',
    });

    expect(useSessionUIStore.getState().newSessionDraft.target).toBe('chat');
  });

  test('falls back to Chat when the last project target no longer exists', () => {
    getDeferredSafeStorage().setItem(
      DRAFT_TARGET_KEY,
      JSON.stringify({ projectId: 'proj-removed', directory: '/projects/removed', target: 'project' }),
    );

    useSessionUIStore.getState().openNewSessionDraft();

    expect(useSessionUIStore.getState().newSessionDraft.target).toBe('chat');
  });
});

describe('createSession draft lifecycle', () => {
  let originalCreateSession;
  let originalGetDirectoryAvailability;
  let originalProjects;
  let originalActiveProjectId;
  let originalDirectoryState;
  let originalClientDirectory;
  let originalLastDirectory;

  beforeEach(() => {
    originalCreateSession = opencodeClient.createSession;
    originalGetDirectoryAvailability = opencodeClient.getDirectoryAvailability;
    originalProjects = useProjectsStore.getState().projects;
    originalActiveProjectId = useProjectsStore.getState().activeProjectId;
    originalDirectoryState = useDirectoryStore.getState();
    originalClientDirectory = opencodeClient.getDirectory();
    originalLastDirectory = getDeferredSafeStorage().getItem('lastDirectory');
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      newSessionDraft: { open: true, directoryOverride: '/projects/alpha', parentID: null, title: 'Draft title' },
    });
  });

  afterEach(() => {
    opencodeClient.createSession = originalCreateSession;
    opencodeClient.getDirectoryAvailability = originalGetDirectoryAvailability;
    useProjectsStore.setState({ projects: originalProjects, activeProjectId: originalActiveProjectId });
    useDirectoryStore.setState(originalDirectoryState, true);
    opencodeClient.setDirectory(originalClientDirectory ?? undefined);
    if (originalLastDirectory === null) {
      getDeferredSafeStorage().removeItem('lastDirectory');
    } else {
      getDeferredSafeStorage().setItem('lastDirectory', originalLastDirectory);
    }
  });

  test('keeps the draft open when session creation fails', async () => {
    opencodeClient.createSession = async () => {
      throw new Error('offline');
    };

    const session = await useSessionUIStore.getState().createSession('Draft title', '/projects/alpha');

    expect(session).toBeNull();
    expect(useSessionUIStore.getState().newSessionDraft.open).toBe(true);
    expect(useSessionUIStore.getState().newSessionDraft.title).toBe('Draft title');
  });

  test('rewrites an implicit new-chat draft to the active project before the session is created', async () => {
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useDirectoryStore.getState().setDirectory('/private/deleted-worktree', { showOverlay: false });
    opencodeClient.getDirectoryAvailability = async () => 'missing';

    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/private/deleted-worktree' });
    await Bun.sleep(0);

    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe('/projects/main');
    expect(useSessionUIStore.getState().newSessionDraft.selectedProjectId).toBe('project-main');
    expect(getDeferredSafeStorage().getItem('lastDirectory')).toBe('/private/deleted-worktree');
  });

  test('falls back to the current active project when a regular new-chat directory is missing', async () => {
    const createSessionCalls = [];
    useProjectsStore.setState({
      projects: [
        { id: 'project-draft', path: '/projects/draft', label: 'Draft' },
        { id: 'project-active', path: '/projects/active', label: 'Active' },
      ],
      activeProjectId: 'project-active',
    });
    useDirectoryStore.getState().setDirectory('/private/deleted-worktree', { showOverlay: false });
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/private/deleted-worktree' });
    opencodeClient.getDirectoryAvailability = async () => 'missing';
    opencodeClient.createSession = async (_params, directory) => {
      createSessionCalls.push(directory);
      return { id: 'session-fallback', directory, time: { created: 1, updated: 1 } };
    };

    await useSessionUIStore.getState().createSession('Draft title', '/private/deleted-worktree');

    expect(createSessionCalls).toEqual(['/projects/active']);
    expect(useDirectoryStore.getState().currentDirectory).toBe('/projects/active');
    expect(getDeferredSafeStorage().getItem('lastDirectory')).toBe('/projects/active');
  });

  test('keeps an explicitly pinned worktree directory unchanged', async () => {
    const createSessionCalls = [];
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/private/deleted-worktree', preserveDirectoryOverride: true });
    expect(useSessionUIStore.getState().newSessionDraft.preserveDirectoryOverride).toBe(true);
    opencodeClient.getDirectoryAvailability = async () => 'missing';
    opencodeClient.createSession = async (_params, directory) => {
      createSessionCalls.push(directory);
      return { id: 'session-pinned', directory, time: { created: 1, updated: 1 } };
    };

    await useSessionUIStore.getState().createSession('Draft title', '/private/deleted-worktree');

    expect(createSessionCalls).toEqual(['/private/deleted-worktree']);
  });

  test('never moves a draft in an isolated space to the project, pinned or not', async () => {
    const createSessionCalls = [];
    const spaceDirectory = '/spaces/0123456789ab/main';
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    // The host's probe cannot see inside a space and calls its directory missing.
    opencodeClient.getDirectoryAvailability = async () => 'missing';
    opencodeClient.createSession = async (_params, directory) => {
      createSessionCalls.push(directory);
      return { id: 'session-space', directory, time: { created: 1, updated: 1 } };
    };
    useSessionUIStore.getState().openNewSessionDraft({ selectedProjectId: 'project-main', directoryOverride: spaceDirectory });
    expect(useSessionUIStore.getState().newSessionDraft.preserveDirectoryOverride).toBe(true);
    useSessionUIStore.getState().setDraftPreserveDirectoryOverride(false);

    await useSessionUIStore.getState().createSession('Draft title', spaceDirectory);

    expect(createSessionCalls).toEqual([spaceDirectory]);
  });

  test('keeps a ChatInput-style current-directory draft recoverable when that path is missing', async () => {
    const createSessionCalls = [];
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useDirectoryStore.getState().setDirectory('/private/deleted-worktree', { showOverlay: false });
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/private/deleted-worktree' });
    expect(useSessionUIStore.getState().newSessionDraft.preserveDirectoryOverride).not.toBe(true);
    opencodeClient.getDirectoryAvailability = async () => 'missing';
    opencodeClient.createSession = async (_params, directory) => {
      createSessionCalls.push(directory);
      return { id: 'session-chat-input', directory, time: { created: 1, updated: 1 } };
    };

    await useSessionUIStore.getState().createSession('Draft title', '/private/deleted-worktree');

    expect(createSessionCalls).toEqual(['/projects/main']);
  });

  test('keeps the stale directory when its availability cannot be confirmed', async () => {
    const createSessionCalls = [];
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useDirectoryStore.getState().setDirectory('/private/unavailable-worktree', { showOverlay: false });
    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/private/unavailable-worktree' });
    opencodeClient.getDirectoryAvailability = async () => 'unknown';
    opencodeClient.createSession = async (_params, directory) => {
      createSessionCalls.push(directory);
      return { id: 'session-unavailable', directory, time: { created: 1, updated: 1 } };
    };

    await useSessionUIStore.getState().createSession('Draft title', '/private/unavailable-worktree');

    expect(createSessionCalls).toEqual(['/private/unavailable-worktree']);
    expect(useDirectoryStore.getState().currentDirectory).toBe('/private/unavailable-worktree');
  });

  test('still creates against the active project when the draft is rewritten during the create probe', async () => {
    const createSessionCalls = [];
    const availabilityResolvers = [];
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useDirectoryStore.getState().setDirectory('/private/deleted-worktree', { showOverlay: false });
    opencodeClient.getDirectoryAvailability = () => new Promise((resolve) => {
      availabilityResolvers.push(resolve);
    });
    opencodeClient.createSession = async (_params, directory) => {
      createSessionCalls.push(directory);
      return { id: 'session-race', directory, time: { created: 1, updated: 1 } };
    };

    useSessionUIStore.getState().openNewSessionDraft({ directoryOverride: '/private/deleted-worktree' });
    const createPromise = useSessionUIStore.getState().createSession('Draft title', '/private/deleted-worktree');
    expect(availabilityResolvers.length).toBe(2);

    availabilityResolvers[0]('missing');
    await Bun.sleep(0);
    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe('/projects/main');

    availabilityResolvers[1]('missing');
    const session = await createPromise;

    expect(session).not.toBeNull();
    expect(createSessionCalls).toEqual(['/projects/main']);
  });

  for (const change of ['new draft', 'new work', 'new project', 'other folder', 'return to folder', 'pending', 'bootstrap', 'runtime round trip', 'new fallback', 'available', 'normalized project']) {
    test(`missing directory recovery stays with its original draft: ${change}`, async () => {
      const previous = useSessionUIStore.getState();
      const config = useConfigStore.getState();
      const runtime = { apiBaseUrl: getRuntimeApiBaseUrl(), runtimeKey: getRuntimeKey() };
      const project = { id: 'first', path: '/repo/app' };
      const other = { id: 'second', path: '/repo' };
      const root = '/checkout';
      const activated = [];
      const target = () => getDeferredSafeStorage().getItem('oc.chatInput.lastDraftTarget');
      const { promise: availability, resolve: finish } = Promise.withResolvers();
      const prefix = spyOn(gitHttp, 'resolveGitRepositoryPrefix').mockImplementation(async path => path === project.path ? 'app' : '');
      const validate = spyOn(gitHttp, 'validateWorktreeDirectory').mockImplementation(async (resolvedCwd, resolvedWorktreeRoot) =>
        ({ valid: true, insideWorktreeRoot: true, resolvedCwd, resolvedWorktreeRoot }));
      try {
        useProjectsStore.setState({ projects: [project, other], activeProjectId: project.id });
        useConfigStore.setState({ activateDirectory: async directory => { activated.push(directory); } });
        useSessionUIStore.setState({ availableWorktreesByProject: new Map([[other.path, [{ path: root, projectDirectory: other.path, branch: 'topic', label: 'topic' }]]]) });
        opencodeClient.getDirectoryAvailability = () => availability;
        const ui = useSessionUIStore.getState();
        ui.openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: root, workDraftId: 'a' });
        const first = useSessionUIStore.getState().newSessionDraft;
        opencodeClient.getDirectoryAvailability = async () => 'available';
        if (change === 'new draft') ui.openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: root, workDraftId: 'a' });
        if (change === 'new work') ui.overrideNewSessionDraftTarget({ workDraftId: 'b' });
        if (change === 'new project') ui.setNewSessionDraftTarget({ projectId: other.id, directoryOverride: root });
        if (change === 'other folder' || change === 'return to folder') ui.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: '/other' });
        if (change === 'return to folder') ui.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: root });
        if (change === 'pending') ui.setPendingDraftWorktreeRequest('creating');
        if (change === 'bootstrap') ui.setDraftBootstrapPendingDirectory(root);
        if (change === 'new fallback') useProjectsStore.getState().setActiveProjectIdOnly(other.id);
        if (change === 'normalized project') {
          const { createProjectIdFromPath } = await import('@/lib/projectId');
          const canonical = { ...project, id: createProjectIdFromPath(project.path) };
          useProjectsStore.setState({ projects: [canonical, other], activeProjectId: canonical.id });
          ui.setNewSessionDraftTarget({ projectId: canonical.id, directoryOverride: root });
        }
        if (change === 'runtime round trip') {
          ui.prepareForRuntimeSwitch(runtime.runtimeKey);
          switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: 'fixture-other' });
          ui.restoreForRuntimeSwitch('fixture-other', runtime.runtimeKey);
          ui.prepareForRuntimeSwitch('fixture-other');
          switchRuntimeEndpoint(runtime);
          ui.restoreForRuntimeSwitch(runtime.runtimeKey, 'fixture-other');
        }
        await new Promise(resolve => setImmediate(resolve));
        const selected = useSessionUIStore.getState().newSessionDraft;
        const persisted = target();
        if (change === 'new draft') expect(selected.draftId).not.toBe(first.draftId);
        if (change === 'new project') expect(selected.worktreeStartDirectory.directory).toBe(root);
        activated.length = 0;
        finish(change === 'available' ? 'available' : 'missing');
        await new Promise(resolve => setImmediate(resolve));
        if (change === 'normalized project') {
          expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(project.path);
          expect(activated).toEqual([project.path]);
          expect(JSON.parse(target()).directory).toBe(project.path);
        } else {
          expect(useSessionUIStore.getState().newSessionDraft).toBe(selected);
          expect(target()).toBe(persisted);
          expect(activated).toEqual([]);
        }
      } finally {
        finish('unknown');
        prefix.mockRestore();
        validate.mockRestore();
        if (getRuntimeKey() !== runtime.runtimeKey) switchRuntimeEndpoint(runtime);
        useConfigStore.setState(config, true);
        useSessionUIStore.setState(previous, true);
      }
    });
  }

  for (const operation of ['open', 'create', 'materialize']) for (const result of ['available', 'missing', 'manual fallback', 'during cleanup']) {
    if (operation === 'open' && !['available', 'missing'].includes(result)) continue;
    test(`a changed target survives the ${operation} probe: ${result}`, async () => {
      const previous = useSessionUIStore.getState();
      const project = { id: 'owner', path: '/primary' };
      const draft = { selectedProjectId: project.id, directoryOverride: '/checkout' };
      const { promise: hold, resolve: finish } = Promise.withResolvers();
      const { promise: probing, resolve: started } = Promise.withResolvers();
      const cleanup = Promise.withResolvers();
      const startedCleanup = Promise.withResolvers();
      const originalCleanup = opencodeClient.captureSessionCleanup;
      const created = [];
      try {
        useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
        const ui = useSessionUIStore.getState();
        opencodeClient.getDirectoryAvailability = async () => 'available';
        if (operation !== 'open') {
          ui.openNewSessionDraft(draft);
          await new Promise(resolve => setImmediate(resolve));
        }
        opencodeClient.getDirectoryAvailability = () => { started(); return hold; };
        if (result === 'during cleanup') opencodeClient.captureSessionCleanup = async () => {
          startedCleanup.resolve();
          await cleanup.promise;
          return async () => {};
        };
        opencodeClient.createSession = async (_, directory) => { created.push(directory); return { id: 'stale', directory, time: { created: 1, updated: 1 } }; };
        const action = operation === 'open' ? ui.openNewSessionDraft(draft) : operation === 'create'
          ? ui.createSession('test', draft.directoryOverride)
          : materializeOpenDraftSession({ providerID: 'fixture', modelID: 'test' }).catch(() => null);
        await probing;
        opencodeClient.getDirectoryAvailability = async () => 'available';
        finish(result === 'available' ? 'available' : 'missing');
        if (result === 'during cleanup') await startedCleanup.promise;
        else await Promise.resolve();
        expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(draft.directoryOverride);
        if (result === 'manual fallback') ui.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: project.path });
        else ui.openNewSessionDraft({ ...draft, workDraftId: 'replacement' });
        const replacement = useSessionUIStore.getState().newSessionDraft;
        cleanup.resolve();
        await action;
        await new Promise(resolve => setImmediate(resolve));
        expect(created).toEqual([]);
        expect(useSessionUIStore.getState().newSessionDraft).toBe(replacement);
        expect(JSON.parse(getDeferredSafeStorage().getItem('oc.chatInput.lastDraftTarget')).directory).toBe(replacement.directoryOverride);
      } finally {
        finish('unknown');
        cleanup.resolve();
        opencodeClient.captureSessionCleanup = originalCleanup;
        useSessionUIStore.setState(previous, true);
      }
    });
  }

  for (const operation of ['create', 'materialize']) for (const target of ['active', 'pinned']) {
    for (const pause of ['capture', 'request', 'published', 'uncertain']) {
      test(`${operation} in the ${target} directory leaves a replacement Chat intact during ${pause}`, async () => {
        const previous = useSessionUIStore.getState();
        const globals = useGlobalSessionsStore.getState();
        const originalFetch = globalThis.fetch;
        const project = { id: 'primary', path: '/primary' };
        const directory = target === 'active' ? project.path : '/checkout';
        const created = { id: `created-${operation}-${target}-${pause}`, directory, time: { created: 1, updated: 1 } };
        const started = Promise.withResolvers();
        const release = Promise.withResolvers();
        const deleted = [];
        const cleaned = [];
        const probes = [];
        const creates = [];
        const capture = spyOn(opencodeClient, 'captureSessionCleanup').mockImplementation(async () => {
          if (pause === 'capture') {
            started.resolve();
            await release.promise;
          }
          return async id => { cleaned.push(id); };
        });
        const home = spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/fixture', chatsRoot: '/fixture/chats' });
        const mkdir = spyOn(opencodeClient, 'createDirectory').mockImplementation(async path => ({ path, success: true }));
        try {
          globalThis.fetch = async (input, init) => {
            const url = input instanceof Request ? input.url : String(input);
            if (url.endsWith('/api/fs/delete')) deleted.push(JSON.parse(init.body).path);
            return Response.json({});
          };
          useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
          opencodeClient.getDirectoryAvailability = async path => { probes.push(path); return 'available'; };
          opencodeClient.createSession = async (_, path) => {
            creates.push(path);
            started.resolve();
            await release.promise;
            if (pause === 'uncertain') throw new Error('Connection lost after acceptance');
            return created;
          };
          const ui = useSessionUIStore.getState();
          ui.openNewSessionDraft({ selectedProjectId: project.id, directoryOverride: directory, preserveDirectoryOverride: target === 'pinned' });
          const action = operation === 'create' ? ui.createSession('test', directory)
            : materializeOpenDraftSession({ providerID: 'fixture', modelID: 'test' });
          await started.promise;
          if (pause === 'published') globals.upsertSession(created);
          ui.openNewSessionDraft({ target: 'chat', initialPrompt: 'keep this draft' });
          const prepared = await ui.prepareChatDraftDirectory();
          expect(prepared).toBeTruthy();
          const replacement = useSessionUIStore.getState().newSessionDraft;
          const saved = getDeferredSafeStorage().getItem('oc.chatInput.lastDraftTarget');
          release.resolve();
          if (operation === 'create') expect(await action).toBeNull();
          else await expect(action).rejects.toThrow('Failed to create session');
          expect(useSessionUIStore.getState().newSessionDraft).toBe(replacement);
          expect(useSessionUIStore.getState().currentSessionId).toBeNull();
          expect(getDeferredSafeStorage().getItem('oc.chatInput.lastDraftTarget')).toBe(saved);
          expect(probes).toEqual([]);
          expect(creates).toEqual(pause === 'capture' ? [] : [directory]);
          expect(cleaned).toEqual([]);
          expect(deleted).toEqual([]);
        } finally {
          release.resolve();
          globalThis.fetch = originalFetch;
          capture.mockRestore();
          home.mockRestore();
          mkdir.mockRestore();
          useGlobalSessionsStore.setState(globals, true);
          useSessionUIStore.setState(previous, true);
        }
      });
    }
  }

  for (const phase of ['before dispatch', 'accepted', 'uncertain', 'transition']) {
    test(`Chat materialization cleans up only an unsubmitted folder: ${phase}`, async () => {
      const original = useSessionUIStore.getState();
      const globals = useGlobalSessionsStore.getState();
      const originalFetch = globalThis.fetch;
      const entered = Promise.withResolvers();
      const reply = Promise.withResolvers();
      const requests = [];
      const removed = [];
      const id = `ses_${phase.replace(' ', '_')}`;
      const capture = spyOn(opencodeClient, 'captureSessionCleanup').mockImplementation(async () => {
        if (phase === 'before dispatch') {
          entered.resolve();
          await reply.promise;
        }
        return async key => { removed.push(key); };
      });
      const home = spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/fixture', chatsRoot: '/fixture/chats' });
      const mkdir = spyOn(opencodeClient, 'createDirectory').mockImplementation(async path => ({ path, success: true }));
      let stop;
      try {
        globalThis.fetch = async (input, init) => {
          const url = input instanceof Request ? input.url : String(input);
          if (url.endsWith('/api/fs/delete')) removed.push(JSON.parse(init.body).path);
          return Response.json({});
        };
        opencodeClient.createSession = async (_, directory) => {
          requests.push(directory);
          entered.resolve();
          await reply.promise;
          if (phase === 'uncertain') throw new Error('Response lost after acceptance');
          return { id, directory, time: { created: 1, updated: 1 } };
        };
        const ui = useSessionUIStore.getState();
        ui.openNewSessionDraft({ target: 'chat', workDraftId: 'first' });
        const first = await ui.prepareChatDraftDirectory();
        const pending = materializeOpenDraftSession({ providerID: 'fixture', modelID: 'test' });
        await entered.promise;
        const rejected = expect(pending).rejects.toThrow('Failed to create session');
        const replace = () => ui.openNewSessionDraft({ target: 'chat', workDraftId: 'second' });
        if (phase === 'transition') {
          stop = useSessionUIStore.subscribe(state => {
            if (state.materializedDraftSessionId !== id) return;
            stop();
            expect(state.newSessionDraft.workDraftId).toBe('first');
            replace();
          });
          reply.resolve();
          await rejected;
        } else {
          replace();
        }
        const second = await ui.prepareChatDraftDirectory();
        expect(first).toBeTruthy();
        expect(second).toBeTruthy();
        expect(second).not.toBe(first);
        if (phase !== 'transition') {
          reply.resolve();
          await rejected;
        }
        const state = useSessionUIStore.getState();
        expect(state.currentSessionId).toBeNull();
        expect(state.newSessionDraft).toMatchObject({ open: true, workDraftId: 'second', preparedChatDirectory: second });
        expect(requests).toEqual(phase === 'before dispatch' ? [] : [first]);
        expect(removed).toEqual(phase === 'before dispatch' ? [first] : []);
      } finally {
        stop?.();
        reply.resolve();
        globalThis.fetch = originalFetch;
        capture.mockRestore();
        home.mockRestore();
        mkdir.mockRestore();
        useGlobalSessionsStore.setState(globals, true);
        useSessionUIStore.setState(original, true);
      }
    });
  }

  for (const phase of ['empty', 'prepared', 'mkdir', 'published', 'consumed', 'reused', 'send', 'reentrant', 'cleanup']) {
    test(`a Chat target survives an older operation on the same draft: ${phase}`, async () => {
      const previous = useSessionUIStore.getState();
      const config = useConfigStore.getState();
      const originalFetch = globalThis.fetch;
      const chats = await import('@/lib/chatDirectories');
      const capture = chats.captureChatDirectoryCleanup;
      const started = Promise.withResolvers();
      const release = Promise.withResolvers();
      const made = [];
      const removed = [];
      const creates = [];
      const project = { id: 'primary', path: '/primary' };
      let armed = false;
      const pause = async () => {
        if (!armed) return;
        armed = false;
        started.resolve();
        await release.promise;
      };
      const home = spyOn(opencodeClient, 'getFilesystemHomeInfo').mockResolvedValue({ home: '/fixture', chatsRoot: '/fixture/chats' });
      const directoryCapture = spyOn(chats, 'captureChatDirectoryCleanup').mockImplementation(async key => {
        const cleanup = await capture(key);
        if (['empty', 'prepared', 'send', 'reentrant'].includes(phase)) await pause();
        if (phase === 'cleanup') return (directory, guard) => {
          useSessionUIStore.getState().overrideNewSessionDraftTarget({ preparedChatDirectory: directory });
          return cleanup(directory, guard);
        };
        return cleanup;
      });
      const mkdir = spyOn(opencodeClient, 'createDirectory').mockImplementation(async path => {
        made.push(path);
        if (phase === 'mkdir') await pause();
        return { success: true, path };
      });
      const sessionCapture = spyOn(opencodeClient, 'captureSessionCleanup').mockImplementation(async () => {
        if (['consumed', 'reused', 'cleanup'].includes(phase)) await pause();
        return async id => { removed.push(id); };
      });
      let stop;
      try {
        globalThis.fetch = async (input, init) => {
          const url = input instanceof Request ? input.url : String(input);
          if (url.endsWith('/api/fs/delete')) removed.push(JSON.parse(init.body).path);
          return Response.json({});
        };
        useConfigStore.setState({ isConnected: true, hasEverConnected: true, activateDirectory: async () => {} });
        useProjectsStore.setState({ projects: [project], activeProjectId: project.id });
        opencodeClient.getDirectoryAvailability = async () => 'available';
        opencodeClient.createSession = async (_, directory) => {
          creates.push(directory);
          throw new Error('Unexpected create');
        };
        const ui = useSessionUIStore.getState();
        ui.openNewSessionDraft({ target: 'chat' });
        ui.setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null });
        if (phase === 'prepared') await ui.prepareChatDraftDirectory();
        const first = useSessionUIStore.getState().newSessionDraft;
        const switchBack = () => {
          ui.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: project.path });
          ui.setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null });
          return ui.prepareChatDraftDirectory();
        };
        let preparing;
        if (phase === 'reentrant') stop = useSessionUIStore.subscribe(state => {
          if (state.newSessionDraft.target !== 'project') return;
          stop();
          ui.setNewSessionDraftTarget({ projectId: CHAT_DRAFT_PROJECT_ID, directoryOverride: null });
          preparing = ui.prepareChatDraftDirectory();
        });
        if (phase === 'published') stop = useSessionUIStore.subscribe(state => {
          if (!state.newSessionDraft.preparedChatDirectory) return;
          stop();
          preparing = switchBack();
          started.resolve();
        });
        armed = true;
        const pending = phase === 'send'
          ? ui.sendMessage('original', 'fixture', 'test', 'build', undefined, undefined, undefined, undefined, 'normal', { draftSnapshot: first })
          : materializeOpenDraftSession({ providerID: 'fixture', modelID: 'test' });
        const result = pending.then(() => 'completed', () => 'cancelled');
        await started.promise;
        if (phase === 'reused') ui.overrideNewSessionDraftTarget({ preparedChatDirectory: made[0] });
        else if (phase === 'reentrant') ui.setNewSessionDraftTarget({ projectId: project.id, directoryOverride: project.path });
        else if (phase === 'consumed' || phase === 'cleanup') preparing = ui.prepareChatDraftDirectory();
        else if (phase !== 'published') preparing = switchBack();
        if (phase === 'mkdir') release.resolve();
        const next = phase === 'reused' ? made[0] : await preparing;
        release.resolve();
        expect(await result).toBe('cancelled');
        expect(next).toBeTruthy();
        expect(useSessionUIStore.getState().newSessionDraft).toMatchObject({
          open: true, target: 'chat', draftId: first.draftId, workDraftId: first.workDraftId,
          preparedChatDirectory: phase === 'cleanup' ? made[0] : next,
        });
        expect(creates).toEqual([]);
        expect(removed).not.toContain(next);
        if (phase === 'cleanup') expect(removed).toEqual([]);
        if (['prepared', 'mkdir', 'published', 'consumed'].includes(phase)) {
          expect(next).not.toBe(made[0]);
          expect(removed).toEqual([made[0]]);
        }
      } finally {
        release.resolve();
        stop?.();
        for (const spy of [sessionCapture, mkdir, directoryCapture, home]) spy.mockRestore();
        globalThis.fetch = originalFetch;
        useSessionUIStore.setState(previous, true);
        useConfigStore.setState(config, true);
      }
    });
  }

  test('does not persist a fallback when session creation fails', async () => {
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: '/projects/main', label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useDirectoryStore.getState().setDirectory('/private/deleted-worktree', { showOverlay: false });
    useSessionUIStore.getState().openNewSessionDraft();
    opencodeClient.getDirectoryAvailability = async () => 'missing';
    opencodeClient.createSession = async () => {
      throw new Error('offline');
    };

    const session = await useSessionUIStore.getState().createSession('Draft title', '/private/deleted-worktree');

    expect(session).toBeNull();
    expect(useDirectoryStore.getState().currentDirectory).toBe('/private/deleted-worktree');
    expect(getDeferredSafeStorage().getItem('lastDirectory')).toBe('/private/deleted-worktree');
  });
});

// ---------------------------------------------------------------------------
// Issues #2222 and #2315 — send target must be snapshotted at submit time so a
// later sidebar/project selection cannot reroute a pending draft or session
// send to whichever session happens to be current when the async work resumes.
// ---------------------------------------------------------------------------
describe('sendMessage draft snapshot (issues #2222 / #2315)', () => {
  const sendMessageCalls = [];
  const createSessionCalls = [];
  let originalSendMessage;
  let originalCreateSession;

  beforeEach(() => {
    sendMessageCalls.length = 0;
    createSessionCalls.length = 0;
    useProjectsStore.setState({ projects: [{ id: 'project-alpha', path: '/projects/alpha' }] });

    const childStore = {
      getState: () => ({ session: [], message: {}, part: {}, session_status: {} }),
      setState: () => {},
    };
    const childStores = {
      children: new Map(),
      ensureChild: () => childStore,
      getChild: () => childStore,
    };
    setActionRefs(childStores, () => '/projects/alpha');
    setOptimisticRefs(() => {}, () => {});
    useConfigStore.setState({ isConnected: true });

    originalSendMessage = opencodeClient.sendMessage;
    originalCreateSession = opencodeClient.createSession;
    opencodeClient.sendMessage = async (params) => {
      sendMessageCalls.push(params);
      return 'msg';
    };
    opencodeClient.createSession = async (params, directory) => {
      createSessionCalls.push(directory);
      // A draft's first send mints the id and OpenCode creates the session under it.
      return { id: params?.id ?? 'session-materialized', directory: directory ?? '/projects/alpha', time: { created: 1, updated: 1 } };
    };
  });

  afterEach(() => {
    opencodeClient.sendMessage = originalSendMessage;
    opencodeClient.createSession = originalCreateSession;
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
    });
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useSessionDisplayStore.setState({ singleProjectId: null });
  });

  test.each([
    { recordEffort: true, fails: false, expected: 'high' },
    { recordEffort: true, fails: true, expected: 'low' },
    { recordEffort: false, fails: false, expected: 'low' },
  ])('draft effort recording $recordEffort with send failure $fails', async ({ recordEffort, fails, expected }) => {
    useUIStore.setState({ lastUsedEfforts: { 'provider-a/model-a': 'low' } });
    const draftSnapshot = {
      draftId: `effort-${recordEffort}-${fails}`,
      open: true,
      directoryOverride: '/projects/alpha',
      parentID: null,
    };
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      newSessionDraft: draftSnapshot,
    });
    if (fails) opencodeClient.sendMessage = async () => { throw new Error('offline'); };

    const send = useSessionUIStore.getState().sendMessage(
      'message', 'provider-a', 'model-a', undefined, undefined, undefined, undefined,
      'high', 'normal', { draftSnapshot, recordEffort },
    );
    if (fails) {
      await expect(send).rejects.toThrow('offline');
    } else {
      await send;
    }

    expect(createSessionCalls).toHaveLength(1);
    expect(useUIStore.getState().lastUsedEfforts).toEqual({ 'provider-a/model-a': expected });
  });

  test.each([false, true])('a completed draft send cannot record effort after a runtime switch, round trip %s', async (roundTrip) => {
    const apiBaseUrl = getRuntimeApiBaseUrl();
    const runtimeKey = getRuntimeKey();
    const draftSnapshot = { draftId: `runtime-effort-${roundTrip}`, open: true, directoryOverride: '/projects/alpha', parentID: null };
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, newSessionDraft: draftSnapshot });
    useUIStore.setState({ lastUsedEfforts: { 'provider-a/model-a': 'low' } });
    let finish;
    let started;
    const pending = new Promise((resolve) => { started = resolve; });
    opencodeClient.sendMessage = () => new Promise((resolve) => {
      finish = resolve;
      started();
    });
    try {
      const sending = useSessionUIStore.getState().sendMessage(
        'message', 'provider-a', 'model-a', undefined, undefined, undefined, undefined,
        'high', 'normal', { draftSnapshot, recordEffort: true },
      );
      await pending;
      switchRuntimeEndpoint({ apiBaseUrl: 'https://effort-other.test', runtimeKey: 'effort-other' });
      if (roundTrip) switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
      finish('msg');
      await sending;
      expect(useUIStore.getState().lastUsedEfforts['provider-a/model-a']).toBe('low');
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
    }
  });

  test('draft send snapshots the draft; switching to another project mid-flight still targets the materialized session', async () => {
    useProjectsStore.setState({
      projects: [
        { id: 'project-alpha', path: '/projects/alpha', label: 'Alpha' },
        { id: 'project-beta', path: '/projects/beta', label: 'Beta' },
      ],
      activeProjectId: 'project-alpha',
    });
    useSessionDisplayStore.setState({ singleProjectId: 'project-alpha' });
    const draftSnapshot = {
      draftId: 902,
      target: 'project',
      selectedProjectId: 'project-alpha',
      open: true,
      directoryOverride: '/projects/alpha',
      parentID: null,
      title: 'Project A draft',
    };
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      newSessionDraft: draftSnapshot,
    });

    const dispatched = Promise.withResolvers();
    const release = Promise.withResolvers();
    const create = opencodeClient.createSession;
    opencodeClient.createSession = async (...args) => {
      dispatched.resolve();
      await release.promise;
      return create(...args);
    };
    const sendPromise = useSessionUIStore.getState().sendMessage(
      'message for project A',
      'provider-a',
      'model-a',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'normal',
      { draftSnapshot },
    );

    await dispatched.promise;
    await useSessionUIStore.getState().setCurrentSession('session-project-b', '/projects/beta');
    expect(useSessionDisplayStore.getState().singleProjectId).toBe('project-beta');
    release.resolve();
    await sendPromise;

    expect(createSessionCalls).toHaveLength(1);
    expect(createSessionCalls[0]).toBe('/projects/alpha');
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].id.startsWith('ses_')).toBe(true);
    expect(sendMessageCalls[0].directory).toBe('/projects/alpha');
    expect(useSessionUIStore.getState().currentSessionId).toBe('session-project-b');
    expect(useSessionDisplayStore.getState().singleProjectId).toBe('project-beta');
  });

  test('a session opened from a chat draft in the app directory reads its own catalog again (#6283)', () => {
    const originalConfig = useConfigStore.getState();
    const originalDirectory = useDirectoryStore.getState();
    const originalProjects = useProjectsStore.getState();
    const activated = [];
    try {
      useProjectsStore.setState({ projects: [{ id: 'alpha', path: '/projects/alpha' }] });
      useDirectoryStore.setState({ currentDirectory: '/projects/alpha' });
      useConfigStore.setState({ activateDirectory: async (directory) => { activated.push(directory); } });

      useSessionUIStore.setState({ newSessionDraft: { open: false, directoryOverride: null, parentID: null } });
      useSessionUIStore.getState().setCurrentSession('session-alpha', '/projects/alpha');
      expect(useSessionUIStore.getState().currentSessionId).toBe('session-alpha');
      expect(activated).toEqual([]);

      useSessionUIStore.setState({ currentSessionId: null, newSessionDraft: { open: true, target: 'chat', draftId: 1, directoryOverride: null, parentID: null } });
      useSessionUIStore.getState().setCurrentSession('session-alpha', '/projects/alpha');
      expect(useSessionUIStore.getState().currentSessionId).toBe('session-alpha');
      expect(activated).toEqual(['/projects/alpha']);
    } finally {
      useConfigStore.setState(originalConfig);
      useDirectoryStore.setState(originalDirectory);
      useProjectsStore.setState(originalProjects);
    }
  });

  test('existing-session send keeps the submit-time target even when selection changes', async () => {
    useSessionUIStore.setState({
      currentSessionId: 'session-project-a',
      currentSessionDirectory: '/projects/alpha',
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
    });

    const sendPromise = useSessionUIStore.getState().sendMessage(
      'message for project A',
      'provider-a',
      'model-a',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'normal',
      { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-project-a', directory: '/projects/alpha' } },
    );

    useSessionUIStore.getState().setCurrentSession('session-project-b', '/projects/beta');

    await sendPromise;

    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].id).toBe('session-project-a');
    expect(sendMessageCalls[0].directory).toBe('/projects/alpha');
  });
});

describe('setCurrentSession and the one-project picker', () => {
  beforeEach(() => {
    useProjectsStore.setState({
      projects: [
        { id: 'project-alpha', path: '/projects/alpha', label: 'Alpha' },
        { id: 'project-beta', path: '/projects/beta', label: 'Beta' },
      ],
      activeProjectId: 'project-beta',
    });
    useSessionDisplayStore.setState({ singleProjectId: 'project-beta' });
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
    useDirectoryStore.setState({ currentDirectory: '/projects/alpha' });
  });

  afterEach(() => {
    useSpacesStore.getState().applyMarks([]);
    useProjectsStore.setState({ projects: [], activeProjectId: null });
    useSessionDisplayStore.setState({ singleProjectId: null });
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  });

  test('following a session the user opened moves the picker to its project', () => {
    useSessionUIStore.getState().setCurrentSession('session-alpha', '/projects/alpha');

    expect(useSessionDisplayStore.getState().singleProjectId).toBe('project-alpha');
  });

  test('a launch restore keeps the remembered picker and still makes its project active', () => {
    useSessionUIStore.getState().setCurrentSession('session-alpha', '/projects/alpha', { keepSingleProject: true });

    expect(useProjectsStore.getState().activeProjectId).toBe('project-alpha');
    expect(useSessionDisplayStore.getState().singleProjectId).toBe('project-beta');
  });

  test.each([
    ['launch restore', true, false, 'project-beta'],
    ['user navigation', false, false, 'project-alpha'],
    ['explicitly reopening the restored session', true, true, 'project-alpha'],
  ])('late space metadata follows the picker policy after %s', (_name, keepSingleProject, reopen, expectedProject) => {
    const spaceId = 'a1b2c3d4e5f6';
    const directory = `/spaces/${spaceId}/app`;
    useSpacesStore.getState().applyMarks([]);
    useSessionUIStore.getState().setCurrentSession('session-picker-space', directory, { keepSingleProject });
    if (reopen) useSessionUIStore.getState().setCurrentSession('session-picker-space', directory);
    const unsubscribe = subscribeSpaceSessionProject(getRuntimeKey());
    try {
      useSpacesStore.getState().applyMarks([{
        id: spaceId, name: 'test-space', state: 'complete',
        projectDirectory: '/projects/alpha', directory,
      }]);
      expect(useProjectsStore.getState().activeProjectId).toBe('project-alpha');
      expect(useSessionDisplayStore.getState().singleProjectId).toBe(expectedProject);
    } finally {
      unsubscribe();
    }
  });
});

describe('routeMessage skill invocation', () => {
  // OpenCode 2.x accepts skills as prompt attachments, separately from commands.
  const sendCommandCalls = [];
  const sendMessageCalls = [];
  const liveLookupCalls = [];
  // Live, directory-scoped command discovery. Tests replace it per case.
  let liveLookup = async () => [];
  let originalSendCommand;
  let originalSendMessage;
  let originalListCommands;
  let originalLoadSkills;
  let liveSkillsLoad = async () => true;

  beforeEach(() => {
    sendCommandCalls.length = 0;
    sendMessageCalls.length = 0;
    liveLookupCalls.length = 0;
    liveLookup = async () => [];

    // Minimal optimistic + connection machinery so routeMessage can dispatch.
    const childStore = {
      getState: () => ({
        session: [],
        message: {},
        part: {},
        session_status: {},
      }),
      setState: () => {},
    };
    const childStores = {
      children: new Map(),
      ensureChild: () => childStore,
      getChild: () => childStore,
    };
    setActionRefs(childStores, () => '/skills/project');
    setOptimisticRefs(() => {}, () => {});
    useConfigStore.setState({ isConnected: true });

    // Commands and skills are resolved per directory. The commands store
    // excludes user skills, so a skill is only known to the skills store.
    useCommandsStore.setState({ commands: [], commandsByDirectory: {} });
    // A complete skills read, so case variants may resolve; partial reads are
    // covered through the real loader in slash-invocation.test.ts.
    useSkillsStore.setState({ skills: [], skillsByDirectory: {}, skillsCompleteByDirectory: { '/skills/project': true } });

    originalSendCommand = opencodeClient.sendCommand;
    originalSendMessage = opencodeClient.sendMessage;
    originalLoadSkills = useSkillsStore.getState().loadSkills;
    liveSkillsLoad = async () => true;
    useSkillsStore.setState({ loadSkills: (directory) => liveSkillsLoad(directory) });
    originalListCommands = opencodeClient.listCommands;
    opencodeClient.listCommands = async (directory) => {
      liveLookupCalls.push(directory);
      return liveLookup(directory);
    };
    opencodeClient.sendCommand = async (params) => {
      sendCommandCalls.push(params);
      return 'msg';
    };
    opencodeClient.sendMessage = async (params) => {
      sendMessageCalls.push(params);
      return 'msg';
    };
  });

  afterEach(() => {
    opencodeClient.sendCommand = originalSendCommand;
    opencodeClient.sendMessage = originalSendMessage;
    opencodeClient.listCommands = originalListCommands;
    useSkillsStore.setState({ skills: [], skillsByDirectory: {}, skillsCompleteByDirectory: {}, loadSkills: originalLoadSkills });
    useCommandsStore.setState({ commands: [], commandsByDirectory: {} });
  });

  test('a newline or tab after the slash word keeps the text a plain prompt', async () => {
    useCommandsStore.setState({ commandsByDirectory: { '/skills/project': [{ name: 'review' }] } });
    liveLookup = async () => [{ name: 'review' }];

    for (const content of ['/review\nsrc', '/review\tsrc']) {
      const route = await routeMessage({
        sessionId: 'session-command',
        directory: '/skills/project',
        content,
        providerID: 'provider-a',
        modelID: 'model-a',
      });
      expect(route).toBe('prompt');
    }

    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls.map((call) => call.text)).toEqual(['/review\nsrc', '/review\tsrc']);
  });

  test('loads skills for an unloaded directory and attaches a skill found there', async () => {
    liveSkillsLoad = async (directory) => {
      useSkillsStore.setState({
        skillsByDirectory: { [directory]: [{ name: 'late-skill', path: '/skills/late-skill/SKILL.md', scope: 'project', source: 'opencode' }] },
      });
      return true;
    };

    await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/late-skill go',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(liveLookupCalls).toEqual(['/skills/project']);
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].skills.names).toEqual(['late-skill']);
  });

  test('keeps command precedence when the live lookups find both', async () => {
    liveLookup = async () => [{ name: 'both' }];
    liveSkillsLoad = async (directory) => {
      useSkillsStore.setState({
        skillsByDirectory: { [directory]: [{ name: 'both', path: '/skills/both/SKILL.md', scope: 'project', source: 'opencode' }] },
      });
      return true;
    };

    await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/both',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(sendCommandCalls).toHaveLength(1);
    expect(sendMessageCalls).toHaveLength(0);
  });

  test('fails the send instead of sending bare text when the skills load fails', async () => {
    liveSkillsLoad = async () => false;

    await expect(routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/unknown-thing',
      providerID: 'provider-a',
      modelID: 'model-a',
    })).rejects.toThrow();
    expect(sendMessageCalls).toHaveLength(0);
  });

  test('a send captured on another runtime instance writes no file and sends nothing', async () => {
    const originalWrite = opencodeClient.writeOpenCodeTempFiles;
    const writes = [];
    opencodeClient.writeOpenCodeTempFiles = async (directory, files, options) => {
      if (options?.isCurrentRuntime && !options.isCurrentRuntime()) throw new Error('The file was not saved because the runtime changed.');
      writes.push(files);
      return files.map(({ filename }) => ({ filename, path: `/tmp/${filename}` }));
    };
    try {
      await expect(routeMessage({
        isCurrentRuntime: () => false,
        sessionId: 'session-skill',
        directory: '/skills/project',
        content: 'see the archive',
        providerID: 'provider-a',
        modelID: 'model-a',
        files: [{ type: 'file', mime: 'application/zip', url: `data:application/zip;base64,${btoa('PK')}`, filename: 'bundle.zip' }],
      })).rejects.toThrow('runtime changed');
      expect(writes).toHaveLength(0);
      expect(sendMessageCalls).toHaveLength(0);
    } finally {
      opencodeClient.writeOpenCodeTempFiles = originalWrite;
    }
  });

  test('attaches a user-installed skill without caller-provided mentions', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'user', source: 'opencode' }] },
    });

    await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0]).toMatchObject({
      text: '/grill-with-docs',
      directory: '/skills/project',
      skills: { names: ['grill-with-docs'] },
    });
    // Without a caller builder the skill is still named if it cannot attach.
    expect(sendMessageCalls[0].skills.instructionFor(['grill-with-docs'])).toContain('$grill-with-docs');
    expect(liveLookupCalls).toEqual([]);
  });

  test('preserves trailing arguments in the skill prompt', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'user', source: 'opencode' }] },
    });

    await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs focus on auth',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].text).toBe('/grill-with-docs focus on auth');
    expect(sendMessageCalls[0].skills.names).toEqual(['grill-with-docs']);
  });

  test('merges the leading skill with inline mentions and preserves their instruction builder', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'project', source: 'agents' }] },
    });
    const instructionFor = (names) => `use: ${names.join(',')}`;
    let submissions = 0;

    const route = await routeMessage({
      runtimeKey: getRuntimeKey(),
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs and /audit',
      providerID: 'provider-a',
      modelID: 'model-a',
      delivery: 'steer',
      skills: { names: ['audit', 'grill-with-docs'], instructionFor },
      appendSubmissions: () => { submissions += 1; },
    });

    expect(route).toBe('prompt');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0]).toMatchObject({
      runtimeKey: getRuntimeKey(),
      delivery: 'steer',
      skills: { names: ['grill-with-docs', 'audit'] },
    });
    expect(sendMessageCalls[0].skills.instructionFor(['audit'])).toBe('use: audit');
    expect(sendMessageCalls[0].messageId).toBeTruthy();
    expect(submissions).toBe(1);
  });

  test('only a steered prompt starts as a waiting steer; an ordinary send keeps its plain bubble', async () => {
    const added = [];
    setOptimisticRefs((input) => { added.push(input.message); }, () => {});

    // Composer Send.
    await routeMessage({ sessionId: 'session-plain', directory: '/skills/project', content: 'plain', providerID: 'provider-a', modelID: 'model-a' });
    // Steer, and Send now from the queue: both hand the prompt over with delivery 'steer'.
    await routeMessage({ sessionId: 'session-steer', directory: '/skills/project', content: 'steered', providerID: 'provider-a', modelID: 'model-a', delivery: 'steer' });

    expect(added.map((message) => message.role)).toEqual(['user', 'user']);
    expect(isWaitingSteer(added[0])).toBe(false);
    expect('pending' in added[0]).toBe(false);
    expect(isWaitingSteer(added[1])).toBe(true);
    expect(sendMessageCalls.map((call) => call.delivery)).toEqual([undefined, 'steer']);
  });

  test('prefers a cached command over a same-name skill', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'inspect', path: '/skills/inspect/SKILL.md', scope: 'project', source: 'agents' }] },
    });
    useCommandsStore.setState({
      commandsByDirectory: { '/skills/project': [{ name: 'inspect', template: 'Inspect $ARGUMENTS carefully.' }] },
    });

    const route = await routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/inspect auth flow',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route).toBe('command');
    expect(sendMessageCalls).toHaveLength(0);
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0]).toMatchObject({ command: 'inspect', arguments: 'auth flow' });
    expect(liveLookupCalls).toEqual([]);
  });

  test('sends a skill prompt with its quoted context', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'user', source: 'opencode' }] },
    });
    const additionalParts = [createContextPart({
      kind: 'code-comment',
      source: 'file',
      fileLabel: 'src/auth.ts',
      startLine: 4,
      endLine: 4,
      language: 'ts',
      code: 'auth();',
      text: 'check this',
    })];

    const route = await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs focus on auth',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts,
    });

    expect(route).toBe('prompt');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].skills.names).toEqual(['grill-with-docs']);
    expect(sendMessageCalls[0].context).toEqual([{ id: expect.stringMatching(/^msg_/), text: additionalParts[0].text, metadata: additionalParts[0].metadata }]);
  });

  describe('a command with attached context in a session with a revert', () => {
    const originalCommitRevert = opencodeClient.commitRevert;
    const commitRevertCalls = [];
    const part = () => createContextPart({
      kind: 'code-comment',
      source: 'file',
      fileLabel: 'src/auth.ts',
      startLine: 4,
      endLine: 4,
      language: 'ts',
      code: 'auth();',
      text: 'check this',
    });
    const seedSession = (session) => {
      const childStores = new ChildStoreManager();
      childStores.ensureChild('/skills/project', { bootstrap: false }).setState({ session: [session] });
      setSyncRefs({}, childStores, '/skills/project');
    };
    const sendCommandWithContext = () => routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/inspect auth flow',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts: [part()],
    });

    beforeEach(() => {
      commitRevertCalls.length = 0;
      opencodeClient.commitRevert = async (...args) => { commitRevertCalls.push(args); };
      useCommandsStore.setState({
        commandsByDirectory: { '/skills/project': [{ name: 'inspect', template: 'Inspect $ARGUMENTS carefully.' }] },
      });
    });

    afterEach(() => {
      opencodeClient.commitRevert = originalCommitRevert;
      setSyncRefs({}, new ChildStoreManager(), '');
    });

    test('hands sendCommand the commit of the staged revert, aimed at the session and its directory', async () => {
      seedSession({ id: 'session-command', directory: '/skills/project', revert: { messageID: 'msg_boundary' } });

      expect(await sendCommandWithContext()).toBe('command');

      await sendCommandCalls[0].commitRevert();
      expect(commitRevertCalls).toEqual([['session-command', '/skills/project']]);
    });

    test('waits for a pending revert before sending a slash command with context', async () => {
      const childStores = new ChildStoreManager();
      const store = childStores.ensureChild('/skills/project', { bootstrap: false });
      store.setState({
        session: [{ id: 'session-command', directory: '/skills/project' }],
        message: { 'session-command': [{ id: 'msg_boundary', sessionID: 'session-command', role: 'user', time: { created: 1 } }] },
      });
      setActionRefs(childStores, () => '/skills/project');
      setSyncRefs({}, childStores, '/skills/project');
      let releaseStage = () => {};
      const stageGate = new Promise((resolve) => { releaseStage = resolve; });
      let started = () => {};
      const stageStarted = new Promise((resolve) => { started = resolve; });
      const readRestorePaths = spyOn(opencodeClient, 'readRevertRestorePaths').mockResolvedValue({ directory: '/skills/project', files: [] });
      const stage = spyOn(opencodeClient, 'stageRevert').mockImplementation(async () => {
        started();
        await stageGate;
        return { messageID: 'msg_boundary' };
      });
      try {
        const reverting = revertToMessage('session-command', 'msg_boundary');
        await stageStarted;
        const sending = sendCommandWithContext();
        await new Promise((resolve) => setTimeout(resolve, 10));
        const sentBeforeStage = sendCommandCalls.length;
        releaseStage();
        await Promise.all([reverting, sending]);
        expect(sentBeforeStage).toBe(0);
        expect(sendCommandCalls).toHaveLength(1);
        await sendCommandCalls[0].commitRevert();
        expect(commitRevertCalls).toEqual([['session-command', '/skills/project']]);
      } finally {
        releaseStage();
        readRestorePaths.mockRestore();
        stage.mockRestore();
        setActionRefs(new ChildStoreManager(), () => '');
      }
    });

    test('reads the marker where the session lives when the send names another directory', async () => {
      seedSession({ id: 'session-command', directory: '/skills/project', revert: { messageID: 'msg_boundary' } });
      useCommandsStore.setState({
        commandsByDirectory: { '/skills/other': [{ name: 'inspect', template: 'Inspect $ARGUMENTS carefully.' }] },
      });

      await routeMessage({
        sessionId: 'session-command',
        directory: '/skills/other',
        content: '/inspect auth flow',
        providerID: 'provider-a',
        modelID: 'model-a',
        additionalParts: [part()],
      });

      await sendCommandCalls[0].commitRevert();
      expect(commitRevertCalls).toEqual([['session-command', '/skills/project']]);
    });

    test('hands over no commit when nothing is staged', async () => {
      seedSession({ id: 'session-command', directory: '/skills/project' });

      await sendCommandWithContext();

      expect(sendCommandCalls[0].commitRevert).toBeUndefined();
    });
  });

  test('a command with a quoted selection still runs as a command', async () => {
    // Sending "/inspect auth flow" as a prompt would skip the template OpenCode
    // 2.x expands only on the command route. The selection travels as a
    // synthetic message the client admits before the command, and any file it
    // brought rides with the command.
    useCommandsStore.setState({
      commandsByDirectory: { '/skills/project': [{ name: 'inspect', template: 'Inspect $ARGUMENTS carefully.' }] },
    });
    const contextFile = { type: 'file', mime: 'text/plain', url: 'data:text/plain,hi', filename: 'f.txt' };
    const part = createContextPart({
      kind: 'code-comment',
      source: 'file',
      fileLabel: 'src/auth.ts',
      startLine: 4,
      endLine: 4,
      language: 'ts',
      code: 'auth();',
      text: 'check this',
    });

    const route = await routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/inspect auth flow',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts: [{ ...part, files: [contextFile] }],
    });

    expect(route).toBe('command');
    expect(sendMessageCalls).toHaveLength(0);
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0]).toMatchObject({
      id: 'session-command',
      directory: '/skills/project',
      command: 'inspect',
      arguments: 'auth flow',
      files: [contextFile],
    });
    expect(sendCommandCalls[0].context[0].metadata.openchamberContext.kind).toBe('code-comment');
  });

  test('includes attached context with the skill prompt', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'user', source: 'opencode' }] },
    });

    const route = await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs focus on auth',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts: [{ text: 'Attached context', synthetic: true }],
    });

    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].context).toEqual([{ id: expect.stringMatching(/^msg_/), text: 'Attached context', metadata: undefined }]);
    expect(route).toBe('prompt');
  });

  test('keeps primary file attachments on the skill prompt', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'user', source: 'opencode' }] },
    });
    const files = [{
      type: 'file',
      mime: 'text/plain',
      url: 'file:///projects/alpha/auth.txt',
      filename: 'auth.txt',
    }];

    const route = await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs focus on auth',
      providerID: 'provider-a',
      modelID: 'model-a',
      files,
      additionalParts: [{ text: 'Attached context', synthetic: true }],
    });

    expect(route).toBe('prompt');
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].files).toEqual(files);
    expect(sendCommandCalls).toHaveLength(0);
  });

  test('carries unmarked synthetic instructions with the skill prompt', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'user', source: 'opencode' }] },
    });
    const instructions = [{ text: 'Resolve the prepared conflict first.', synthetic: true }];

    const route = await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs focus on auth',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts: instructions,
    });

    expect(route).toBe('prompt');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].context[0].text).toBe(instructions[0].text);
  });

  test('an unknown slash name with context stays a prompt, context included', async () => {
    const route = await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/nothing here',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts: [{ text: 'quoted selection', synthetic: true }],
    });

    expect(route).toBe('prompt');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0]).toMatchObject({ text: '/nothing here', context: [{ text: 'quoted selection' }] });
  });

  test('sends an unknown slash token as a plain message after live discovery finds nothing', async () => {
    await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/not-a-real-skill',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(liveLookupCalls).toEqual(['/skills/project']);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendCommandCalls).toHaveLength(0);
  });

  test('matches the command cached for the session directory without a live lookup', async () => {
    // A root project and its worktree can both define `inspect`. The command
    // must be recognised from the session's own directory; what this asserts
    // is that the match happened locally and ran as a command.
    useCommandsStore.setState({
      commandsByDirectory: {
        '/repo': [{ name: 'inspect' }],
        '/repo/worktree': [{ name: 'inspect' }],
      },
    });

    await routeMessage({
      sessionId: 'session-worktree',
      directory: '/repo/worktree',
      content: '/inspect auth flow',
      providerID: 'provider-a',
      modelID: 'model-a',
      additionalParts: [{ text: 'Resolve the prepared conflict first.', synthetic: true }],
    });

    expect(liveLookupCalls).toEqual([]);
    expect(sendMessageCalls).toHaveLength(0);
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0]).toMatchObject({ command: 'inspect', arguments: 'auth flow', directory: '/repo/worktree' });
  });

  test('does not match a skill or command cached for a different directory', async () => {
    useSkillsStore.setState({
      skillsByDirectory: { '/other/project': [{ name: 'grill-with-docs', path: '/skills/grill-with-docs/SKILL.md', scope: 'project', source: 'opencode' }] },
    });
    useCommandsStore.setState({
      commandsByDirectory: { '/other/project': [{ name: 'grill-with-docs', template: 'Other $ARGUMENTS' }] },
    });

    await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/grill-with-docs',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(liveLookupCalls).toEqual(['/skills/project']);
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
  });

  test('dispatches a command that only live discovery knows', async () => {
    liveLookup = async (directory) => directory === '/skills/project'
      ? [{ name: 'deploy', template: 'Deploy $ARGUMENTS' }]
      : [];

    const route = await routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/deploy staging',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route).toBe('command');
    expect(liveLookupCalls).toEqual(['/skills/project']);
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0].command).toBe('deploy');
    expect(sendCommandCalls[0].arguments).toBe('staging');
    expect(sendMessageCalls).toHaveLength(0);
  });

  test('fails the send instead of sending raw slash text when live discovery is rejected', async () => {
    liveLookup = async () => { throw new Error('command list unavailable'); };

    let error = null;
    try {
      await routeMessage({
        sessionId: 'session-command',
        directory: '/skills/project',
        content: '/deploy staging',
        providerID: 'provider-a',
        modelID: 'model-a',
      });
    } catch (caught) {
      error = caught;
    }

    expect(error).toBeInstanceOf(Error);
    expect(error.message).toBe('command list unavailable');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(0);
  });

  test('accepts a uniquely matched capitalized command and preserves registered spelling and arguments', async () => {
    liveLookup = async () => [
      { name: 'reflect', template: 'Reflect on $ARGUMENTS' },
      { name: 'MyCmd', template: 'Run $ARGUMENTS' },
    ];
    useSkillsStore.setState({ skillsByDirectory: { '/skills/project': [] } });

    const route1 = await routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/Reflect  Keep Case  And Spacing',
      providerID: 'provider-a',
      modelID: 'model-a',
    });
    const route2 = await routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/Mycmd Line Two',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route1).toBe('command');
    expect(route2).toBe('command');
    expect(sendMessageCalls).toHaveLength(0);
    expect(sendCommandCalls).toHaveLength(2);
    expect(sendCommandCalls[0]).toMatchObject({ command: 'reflect', arguments: ' Keep Case  And Spacing' });
    expect(sendCommandCalls[1]).toMatchObject({ command: 'MyCmd', arguments: 'Line Two' });
  });

  test('accepts a uniquely matched capitalized skill, uses registered spelling, and preserves arguments', async () => {
    const optimisticMessages = [];
    setOptimisticRefs((input) => { optimisticMessages.push(input.parts?.[0]?.text ?? null); }, () => {});
    liveSkillsLoad = async (directory) => {
      useSkillsStore.setState({
        skillsByDirectory: {
          [directory]: [{ name: 'reflect', path: '/skills/reflect/SKILL.md', scope: 'user', source: 'opencode' }],
        },
      });
      return true;
    };

    const route = await routeMessage({
      sessionId: 'session-skill',
      directory: '/skills/project',
      content: '/Reflect Focus on Auth',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route).toBe('prompt');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].text).toBe('/reflect Focus on Auth');
    expect(sendMessageCalls[0].skills.names).toEqual(['reflect']);
    expect(optimisticMessages).toEqual(['/reflect Focus on Auth']);
  });

  test('resolves a capitalized command or skill via live discovery and keeps same-name command precedence', async () => {
    liveLookup = async () => [{ name: 'reflect' }];
    liveSkillsLoad = async (directory) => {
      useSkillsStore.setState({
        skillsByDirectory: {
          [directory]: [{ name: 'reflect', path: '/skills/reflect/SKILL.md', scope: 'project', source: 'opencode' }],
        },
      });
      return true;
    };

    const route = await routeMessage({
      sessionId: 'session-command',
      directory: '/skills/project',
      content: '/Reflect Auth Flow',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route).toBe('command');
    expect(liveLookupCalls).toEqual(['/skills/project']);
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0]).toMatchObject({ command: 'reflect', arguments: 'Auth Flow' });
    expect(sendMessageCalls).toHaveLength(0);
  });

  test('prefers exact matches over case-insensitive matches across commands and skills', async () => {
    useCommandsStore.setState({
      commandsByDirectory: {
        '/skills/project': [{ name: 'reflect' }, { name: 'goal' }, { name: 'Goal' }],
      },
    });
    useSkillsStore.setState({
      skillsByDirectory: {
        '/skills/project': [{ name: 'Reflect', path: '/skills/Reflect/SKILL.md', scope: 'project', source: 'opencode' }],
      },
    });

    const skillRoute = await routeMessage({
      sessionId: 'session-exact-skill',
      directory: '/skills/project',
      content: '/Reflect Exact Skill',
      providerID: 'provider-a',
      modelID: 'model-a',
    });
    const commandRoute = await routeMessage({
      sessionId: 'session-exact-command',
      directory: '/skills/project',
      content: '/Goal Exact Command',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(liveLookupCalls).toEqual([]);
    expect(skillRoute).toBe('prompt');
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].text).toBe('/Reflect Exact Skill');
    expect(sendMessageCalls[0].skills.names).toEqual(['Reflect']);

    expect(commandRoute).toBe('command');
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0]).toMatchObject({ command: 'Goal', arguments: 'Exact Command' });
  });

  test('never silently chooses between names differing only by case and never rewrites unknown or bare slash text', async () => {
    liveLookup = async () => [{ name: 'clash' }, { name: 'Clash' }, { name: 'mixed' }];
    liveSkillsLoad = async (directory) => {
      useSkillsStore.setState({
        skillsByDirectory: {
          [directory]: [
            { name: 'Mixed', path: '/skills/Mixed/SKILL.md', scope: 'project', source: 'opencode' },
            { name: 'duo', path: '/skills/duo/SKILL.md', scope: 'project', source: 'opencode' },
            { name: 'Duo', path: '/skills/Duo/SKILL.md', scope: 'project', source: 'opencode' },
          ],
        },
      });
      return true;
    };

    const cases = [
      '/CLASH Keep Arg',
      '/MIXED Cross Kind',
      '/DUO Two Skills',
      '/Unknown Arg',
      '/',
      '/ clash',
    ];
    for (const content of cases) {
      const route = await routeMessage({
        sessionId: 'session-ambiguous',
        directory: '/skills/project',
        content,
        providerID: 'provider-a',
        modelID: 'model-a',
      });
      expect(route).toBe('prompt');
    }

    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls.map((call) => ({ text: call.text, skills: call.skills }))).toEqual(
      cases.map((content) => ({ text: content, skills: undefined })),
    );
    // Bare '/' and '/ clash' never trigger live discovery.
    expect(liveLookupCalls).toHaveLength(4);
  });

  test('rechecks live skills on retry after an earlier failed load wrote an empty entry, so an exact-case skill still wins', async () => {
    useCommandsStore.setState({
      commandsByDirectory: { '/skills/project': [{ name: 'reflect' }] },
    });
    // Simulate a previous failed loadSkills writing an empty array into skillsByDirectory.
    useSkillsStore.setState({
      skillsByDirectory: { '/skills/project': [] },
    });
    liveLookup = async () => [{ name: 'reflect' }];
    let attempt = 0;
    liveSkillsLoad = async (directory) => {
      attempt += 1;
      if (attempt === 1) {
        useSkillsStore.setState({ skillsByDirectory: { [directory]: [] } });
        return false;
      }
      useSkillsStore.setState({
        skillsByDirectory: {
          [directory]: [{ name: 'Reflect', path: '/skills/Reflect/SKILL.md', scope: 'project', source: 'opencode' }],
        },
      });
      return true;
    };

    await expect(routeMessage({
      sessionId: 'session-retry-skill',
      directory: '/skills/project',
      content: '/Reflect Check Exact',
      providerID: 'provider-a',
      modelID: 'model-a',
    })).rejects.toThrow('Could not load skills to resolve /Reflect');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(0);

    const route = await routeMessage({
      sessionId: 'session-retry-skill',
      directory: '/skills/project',
      content: '/Reflect Check Exact',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route).toBe('prompt');
    expect(sendCommandCalls).toHaveLength(0);
    expect(sendMessageCalls).toHaveLength(1);
    expect(sendMessageCalls[0].text).toBe('/Reflect Check Exact');
    expect(sendMessageCalls[0].skills.names).toEqual(['Reflect']);
  });

  test('treats duplicate entries with the same exact spelling as one registered name', async () => {
    liveLookup = async () => [
      { name: 'reflect', template: 'First' },
      { name: 'reflect', template: 'Second' },
    ];

    const route = await routeMessage({
      sessionId: 'session-dup',
      directory: '/skills/project',
      content: '/Reflect Arg',
      providerID: 'provider-a',
      modelID: 'model-a',
    });

    expect(route).toBe('command');
    expect(sendCommandCalls).toHaveLength(1);
    expect(sendCommandCalls[0]).toMatchObject({ command: 'reflect', arguments: 'Arg' });
  });
});

describe('goal objective directory scoping', () => {
  let originalSendMessage;
  let originalSendCommand;
  let originalGetSession;
  let originalUpdateSession;
  let originalFetch;
  const metadataWrites = [];

  beforeEach(() => {
    metadataWrites.length = 0;
    const childStore = {
      getState: () => ({ session: [], message: {}, part: {}, session_status: {} }),
      setState: () => {},
    };
    const childStores = {
      children: new Map(),
      ensureChild: () => childStore,
      getChild: () => childStore,
    };
    setActionRefs(childStores, () => '/repo');
    setOptimisticRefs(() => {}, () => {});
    useConfigStore.setState({ isConnected: true });
    useSessionUIStore.setState({
      currentSessionId: 'session-worktree',
      currentSessionDirectory: '/repo/worktree',
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
    });
    useCommandsStore.setState({
      commands: [{ name: 'inspect', template: 'Root inspects $ARGUMENTS.' }],
      commandsByDirectory: {
        '/repo': [{ name: 'inspect', template: 'Root inspects $ARGUMENTS.' }],
        '/repo/worktree': [{ name: 'inspect', template: 'Worktree inspects $ARGUMENTS.' }],
      },
    });
    useSessionGoalArmStore.getState().setArmed(true, null);

    originalSendMessage = opencodeClient.sendMessage;
    originalSendCommand = opencodeClient.sendCommand;
    originalGetSession = opencodeClient.getSession;
    originalUpdateSession = opencodeClient.updateSession;
    originalFetch = globalThis.fetch;
    opencodeClient.sendMessage = async () => 'msg';
    opencodeClient.sendCommand = async () => {};
    opencodeClient.getSession = async () => ({ id: 'session-worktree', metadata: {} });
    opencodeClient.updateSession = async (sessionId, patch, directory) => {
      metadataWrites.push({ sessionId, patch, directory });
      return { id: sessionId, ...patch };
    };
    // Session metadata is OpenChamber-owned on v2: it travels through the
    // server's metadata route, not OpenCode. Every other fetch fails, so the
    // file-backed objective write falls back to the inline objective.
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      const match = /\/api\/openchamber\/sessions\/([^/]+)\/metadata$/.exec(url);
      if (!match || init?.method !== 'POST') return new Response('', { status: 500 });
      const { patch } = JSON.parse(init.body);
      metadataWrites.push({ sessionId: decodeURIComponent(match[1]), patch, directory: '/repo/worktree' });
      return Response.json({ metadata: patch });
    };
  });

  afterEach(() => {
    opencodeClient.sendMessage = originalSendMessage;
    opencodeClient.sendCommand = originalSendCommand;
    opencodeClient.getSession = originalGetSession;
    opencodeClient.updateSession = originalUpdateSession;
    globalThis.fetch = originalFetch;
    useSessionGoalArmStore.getState().setArmed(false, null);
    useCommandsStore.setState({ commands: [], commandsByDirectory: {} });
  });

  test('a slash-command goal objective expands with the target directory template', async () => {
    await useSessionUIStore.getState().sendMessage(
      '/inspect auth flow',
      'provider-a',
      'model-a',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'normal',
      { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' } },
    );

    expect(metadataWrites).toHaveLength(1);
    expect(metadataWrites[0].directory).toBe('/repo/worktree');
    expect(metadataWrites[0].patch.openchamber.goal.objective).toBe('Worktree inspects auth flow.');
  });

  test('a capitalized slash-command goal objective expands with the target directory template and preserves argument casing', async () => {
    const originalListCommands = opencodeClient.listCommands;
    const originalLoadSkills = useSkillsStore.getState().loadSkills;
    opencodeClient.listCommands = async () => [{ name: 'inspect' }];
    useSkillsStore.setState({
      skillsByDirectory: {},
      skillsCompleteByDirectory: { '/repo/worktree': true },
      loadSkills: async () => true,
    });
    try {
      await useSessionUIStore.getState().sendMessage(
        '/Inspect Auth Flow',
        'provider-a',
        'model-a',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'normal',
        { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' } },
      );

      expect(metadataWrites).toHaveLength(1);
      expect(metadataWrites[0].directory).toBe('/repo/worktree');
      expect(metadataWrites[0].patch.openchamber.goal.objective).toBe('Worktree inspects Auth Flow.');
    } finally {
      opencodeClient.listCommands = originalListCommands;
      useSkillsStore.setState({ skillsByDirectory: {}, skillsCompleteByDirectory: {}, loadSkills: originalLoadSkills });
    }
  });

  test('goal mode loads unloaded skills before expanding a non-exact command so an exact skill or cross-kind conflict does not expand the wrong template', async () => {
    const originalListCommands = opencodeClient.listCommands;
    const originalLoadSkills = useSkillsStore.getState().loadSkills;
    opencodeClient.listCommands = async () => [{ name: 'inspect' }];
    useSkillsStore.setState({
      skillsByDirectory: {},
      skillsCompleteByDirectory: { '/repo/worktree': true },
      loadSkills: async (directory) => {
        useSkillsStore.setState({
          skillsByDirectory: {
            [directory]: [{ name: 'Inspect', path: '/skills/Inspect/SKILL.md', scope: 'project', source: 'opencode' }],
          },
        });
        return true;
      },
    });
    try {
      await useSessionUIStore.getState().sendMessage(
        '/Inspect Auth Flow',
        'provider-a',
        'model-a',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'normal',
        { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' } },
      );
      expect(metadataWrites).toHaveLength(1);
      expect(metadataWrites[0].patch.openchamber.goal.objective).toBe('/Inspect Auth Flow');

      useSessionGoalArmStore.getState().setArmed(true, null);
      await useSessionUIStore.getState().sendMessage(
        '/INSPECT Auth Flow',
        'provider-a',
        'model-a',
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        'normal',
        { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' } },
      );
      expect(metadataWrites).toHaveLength(2);
      expect(metadataWrites[1].patch.openchamber.goal.objective).toBe('/INSPECT Auth Flow');
    } finally {
      opencodeClient.listCommands = originalListCommands;
      useSkillsStore.setState({ skillsByDirectory: {}, skillsCompleteByDirectory: {}, loadSkills: originalLoadSkills });
    }
  });

  const sendQueued = (content, queuedGoal) => useSessionUIStore.getState().sendMessage(
    content,
    'provider-a',
    'model-a',
    undefined,
    undefined,
    undefined,
    undefined,
    undefined,
    'normal',
    { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' }, queuedGoal },
  );

  test('a queued message starts the goal it was queued with and leaves the composer arm alone', async () => {
    await sendQueued('Implement this plan: X', { objective: 'the whole plan', tokenBudget: 5000 });

    expect(metadataWrites).toHaveLength(1);
    expect(metadataWrites[0].patch.openchamber.goal).toMatchObject({ objective: 'the whole plan', tokenBudget: 5000 });
    expect(useSessionGoalArmStore.getState().armed).toBe(true);
  });

  test('a queued message without a goal starts none, even while the composer is armed', async () => {
    await sendQueued('plain queued message', null);

    expect(metadataWrites).toHaveLength(0);
    expect(useSessionGoalArmStore.getState().armed).toBe(true);
  });

  test('a queued message goes to OpenCode under the message and context ids it was given, and a part that carries its own id keeps it', async () => {
    const sent = [];
    opencodeClient.sendMessage = async (params) => {
      sent.push(params);
      return params.messageId;
    };
    await useSessionUIStore.getState().sendMessage(
      'queued with context',
      'provider-a',
      'model-a',
      undefined,
      undefined,
      undefined,
      [{ text: 'quoted code', synthetic: true }, { id: 'msg_captured_part', text: 'captured annotation', synthetic: true }],
      undefined,
      'normal',
      {
        target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' },
        queuedGoal: null,
        skills: { names: ['deploy'], instructionFor: (names) => `use: ${names.join(',')}` },
        messageIds: { message: 'msg_queued_prompt', context: (index) => `msg_queued_context_${index}`, skillInstruction: (names) => `msg_queued_instruction_${names.join('_')}` },
      },
    );

    expect(sent).toHaveLength(1);
    expect(sent[0].messageId).toBe('msg_queued_prompt');
    expect(sent[0].context.map((item) => item.id)).toEqual(['msg_queued_context_0', 'msg_captured_part']);
    expect(sent[0].skills.instructionId(['deploy'])).toBe('msg_queued_instruction_deploy');
  });

  test('a lead-return note added ahead of a queued message takes an id of its own after the message\'s context ids', async () => {
    const sent = [];
    opencodeClient.sendMessage = async (params) => {
      sent.push(params);
      return params.messageId;
    };
    const hour = 3_600_000;
    const now = Date.now();
    const childStores = new ChildStoreManager();
    childStores.ensureChild('/repo/worktree', { bootstrap: false }).setState({
      session: [{ id: 'session-worktree', directory: '/repo/worktree', metadata: { openchamber: { lead: { at: now - 4 * hour } } } }],
      message: { 'session-worktree': [
        { id: 'msg_user', sessionID: 'session-worktree', role: 'user', time: { created: now - 3 * hour } },
        { id: 'msg_report', sessionID: 'session-worktree', role: 'synthetic', text: 'report', metadata: { source: 'openchamber-session' }, time: { created: now - 2 * hour } },
        { id: 'msg_reply', sessionID: 'session-worktree', role: 'assistant', agent: 'build', providerID: 'provider-a', modelID: 'model-a', finish: 'stop', time: { created: now - 2 * hour + 1, completed: now - 2 * hour + 2 } },
      ] },
    });
    setSyncRefs({}, childStores, '/repo/worktree');
    try {
      await useSessionUIStore.getState().sendMessage(
        'queued with context', 'provider-a', 'model-a', undefined, undefined, undefined,
        [{ text: 'quoted code', synthetic: true }],
        undefined, 'normal',
        {
          target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' },
          queuedGoal: null,
          messageIds: { message: 'msg_queued_prompt', context: (index) => `msg_queued_context_${index}`, skillInstruction: () => 'msg_queued_instruction' },
        },
      );
    } finally {
      setSyncRefs({}, new ChildStoreManager(), '');
    }

    expect(sent[0].context.map(({ id }) => id)).toEqual(['msg_queued_context_1', 'msg_queued_context_0']);
    expect(sent[0].context[1].text).toBe('quoted code');
  });

  test('a queued message goes out by the route it was claimed with, whatever the catalog says now', async () => {
    const sent = [];
    const commands = [];
    opencodeClient.sendMessage = async (params) => {
      sent.push(params);
      return params.messageId;
    };
    opencodeClient.sendCommand = async (params) => {
      commands.push(params);
    };
    const sendClaimed = (slashRoute) => useSessionUIStore.getState().sendMessage(
      '/Inspect auth flow',
      'provider-a',
      'model-a',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'normal',
      { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-worktree', directory: '/repo/worktree' }, queuedGoal: null, slashRoute },
    );

    await sendClaimed({ kind: 'skill', name: 'inspect' });
    expect(commands).toHaveLength(0);
    expect(sent.map((params) => [params.text, params.skills.names])).toEqual([['/inspect auth flow', ['inspect']]]);

    useCommandsStore.setState({ commands: [], commandsByDirectory: {} });
    await sendClaimed({ kind: 'command', name: 'inspect' });
    expect(commands.map((params) => [params.command, params.arguments])).toEqual([['inspect', 'auth flow']]);
  });
});

describe('archiveSessions option forwarding', () => {
  let originalUpdateSession;
  let updateSessionCalls;

  beforeEach(() => {
    updateSessionCalls = [];
    originalUpdateSession = opencodeClient.updateSession;
    opencodeClient.updateSession = (sessionId) => {
      updateSessionCalls.push(sessionId);
      return Promise.resolve(null);
    };
  });

  afterEach(() => {
    opencodeClient.updateSession = originalUpdateSession;
  });

  // The store used to accept an options object and silently drop it, so a
  // caller-supplied runtime key had no effect. Passing a key that cannot match
  // the active runtime must abort the batch before any SDK call.
  test('honors expectedRuntimeKey instead of discarding the options object', async () => {
    const result = await useSessionUIStore.getState().archiveSessions(['session-x', 'session-y'], {
      expectedRuntimeKey: 'runtime-that-is-not-active',
    });

    expect(result).toEqual({ archivedIds: [], failedIds: ['session-x', 'session-y'] });
    expect(updateSessionCalls).toEqual([]);
  });

  test('unarchiveSessions honors expectedRuntimeKey instead of discarding the options object', async () => {
    const result = await useSessionUIStore.getState().unarchiveSessions(['session-x', 'session-y'], {
      expectedRuntimeKey: 'runtime-that-is-not-active',
    });

    expect(result).toEqual({ restoredIds: [], failedIds: ['session-x', 'session-y'] });
    expect(updateSessionCalls).toEqual([]);
  });
});

describe('deleteSessions option forwarding', () => {
  let originalDeleteSession;
  let deleteSessionCalls;

  beforeEach(() => {
    deleteSessionCalls = [];
    originalDeleteSession = opencodeClient.deleteSession;
    opencodeClient.deleteSession = (sessionId) => {
      deleteSessionCalls.push(sessionId);
      return Promise.resolve(true);
    };
  });

  afterEach(() => {
    opencodeClient.deleteSession = originalDeleteSession;
  });

  // The store accepted an options object and dropped it on both the single and
  // batch delete paths. A key that cannot match the active runtime must abort
  // before any SDK call rather than deleting and erasing persisted state.
  test('honors expectedRuntimeKey on the batch delete instead of discarding options', async () => {
    const result = await useSessionUIStore.getState().deleteSessions(['session-x', 'session-y'], {
      expectedRuntimeKey: 'runtime-that-is-not-active',
    });

    expect(result).toEqual({ deletedIds: [], failedIds: ['session-x', 'session-y'] });
    expect(deleteSessionCalls).toEqual([]);
  });

  test('honors expectedRuntimeKey on the single delete instead of discarding options', async () => {
    const deleted = await useSessionUIStore.getState().deleteSession('session-x', {
      expectedRuntimeKey: 'runtime-that-is-not-active',
    });

    expect(deleted).toBe(false);
    expect(deleteSessionCalls).toEqual([]);
  });
});

describe('sendMessage effort record', () => {
  let originalSendMessage;
  let getSession;

  const SESSION = 'session-effort';
  const PROVIDER = 'provider-a';
  const MODEL = 'model-a';
  const AGENT = 'build';

  const readRecord = () => useSelectionStore
    .getState()
    .getAgentModelVariantForSession(SESSION, AGENT, PROVIDER, MODEL);

  beforeEach(() => {
    getSession = spyOn(opencodeClient, 'getSession').mockResolvedValue({ agent: AGENT });
    const childStore = {
      getState: () => ({ session: [], message: {}, part: {}, session_status: {} }),
      setState: () => {},
    };
    const childStores = {
      children: new Map(),
      ensureChild: () => childStore,
      getChild: () => childStore,
    };
    setActionRefs(childStores, () => '/current/project');
    setOptimisticRefs(() => {}, () => {});
    useConfigStore.setState({
      isConnected: true,
      currentProviderId: PROVIDER,
      currentModelId: MODEL,
      currentAgentName: AGENT,
      currentVariant: undefined,
      currentVariantSelection: { override: undefined, inherited: undefined },
    });
    useSessionUIStore.setState({
      currentSessionId: SESSION,
      currentSessionDirectory: '/current/project',
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
    });
    originalSendMessage = opencodeClient.sendMessage;
    opencodeClient.sendMessage = async () => 'msg';
  });

  afterEach(() => {
    getSession.mockRestore();
    opencodeClient.sendMessage = originalSendMessage;
    useSelectionStore.getState().saveAgentModelVariantForSession(SESSION, AGENT, PROVIDER, MODEL, undefined);
  });

  const send = (variant) => useSessionUIStore.getState().sendMessage(
    'hello', PROVIDER, MODEL, AGENT, undefined, undefined, undefined, variant, 'normal',
  );

  test('a successful send settles its captured runtime pick after a runtime switch', async () => {
    const apiBaseUrl = getRuntimeApiBaseUrl();
    const runtimeKey = getRuntimeKey();
    const selection = useSelectionStore.getState();
    selection.pickSessionModel(SESSION, PROVIDER, MODEL);
    opencodeClient.sendMessage = async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://send-other.test', runtimeKey: 'send-other' });
      selection.pickSessionModel(SESSION, PROVIDER, MODEL);
      return 'msg';
    };
    try {
      await send(undefined);
      expect(selection.getSessionModelPick(SESSION)).toEqual({ providerId: PROVIDER, modelId: MODEL });
      switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
      expect(selection.getSessionModelPick(SESSION)).toBeNull();
    } finally {
      switchRuntimeEndpoint({ apiBaseUrl, runtimeKey });
    }
  });

  test('a successful send leaves a newer pick of the same model unsent', async () => {
    const selection = useSelectionStore.getState();
    selection.pickSessionModel(SESSION, PROVIDER, MODEL);
    opencodeClient.sendMessage = async () => {
      selection.pickSessionModel(SESSION, PROVIDER, MODEL);
      return 'msg';
    };
    await send(undefined);
    expect(selection.getSessionModelPick(SESSION)).toEqual({ providerId: PROVIDER, modelId: MODEL });
    selection.clearSessionSelections(SESSION);
  });

  test('a failed send leaves its model pick unsent', async () => {
    const selection = useSelectionStore.getState();
    selection.pickSessionModel(SESSION, PROVIDER, MODEL);
    opencodeClient.sendMessage = async () => { throw new Error('send refused'); };
    await expect(send(undefined)).rejects.toThrow('send refused');
    expect(selection.getSessionModelPick(SESSION)).toEqual({ providerId: PROVIDER, modelId: MODEL });
    selection.clearSessionSelections(SESSION);
  });

  test('keeps an explicit Default across the send that follows it', async () => {
    // What the picker leaves behind: `null` recorded, and a send that carries
    // no effort because "Default" means exactly that.
    useSelectionStore.getState().saveAgentModelVariantForSession(SESSION, AGENT, PROVIDER, MODEL, null);
    useConfigStore.setState({ currentVariantSelection: { override: null, inherited: 'high' } });

    await send(undefined);

    expect(readRecord()).toBeNull();
  });

  test('records the effort a send carries', async () => {
    useConfigStore.setState({ currentVariantSelection: { override: 'high', inherited: 'high' } });

    await send('high');

    expect(readRecord()).toBe('high');
  });

  test('records no choice when the live selection inherits its effort', async () => {
    useConfigStore.setState({
      currentVariant: 'high',
      currentVariantSelection: { override: undefined, inherited: 'high' },
    });

    await send('high');

    expect(readRecord()).toBe(undefined);
  });
});

const originalHomeInfo = opencodeClient.getFilesystemHomeInfo;
opencodeClient.getFilesystemHomeInfo = async () => ({ home: '/Users/tester' });
await ensureChatsRootDirectory();
opencodeClient.getFilesystemHomeInfo = originalHomeInfo;

describe('missing session directory recovery', () => {
  const missingWorktree = '/projects/main/.worktrees/gone';
  const projectDirectory = '/projects/main';
  const moves = [];
  const probes = [];
  let availability = 'missing';
  let originalGetDirectoryAvailability;
  let originalMoveSession;
  let originalProjects;
  let originalActiveProjectId;
  let originalDirectoryState;
  let originalClientDirectory;
  let originalGlobalState;

  const worktreeSession = (id, directory, parentID = null) => ({
    id,
    parentID: parentID ?? undefined,
    projectID: 'project-main',
    directory,
    project: { worktree: projectDirectory },
    title: id,
    version: '1',
    time: { created: 1, updated: 1 },
  });

  const settle = async () => {
    for (let index = 0; index < 10; index += 1) await Bun.sleep(0);
  };

  beforeEach(() => {
    moves.length = 0;
    probes.length = 0;
    availability = 'missing';
    originalGetDirectoryAvailability = opencodeClient.getDirectoryAvailability;
    originalMoveSession = opencodeClient.moveSession;
    originalProjects = useProjectsStore.getState().projects;
    originalActiveProjectId = useProjectsStore.getState().activeProjectId;
    originalDirectoryState = useDirectoryStore.getState();
    originalClientDirectory = opencodeClient.getDirectory();
    originalGlobalState = useGlobalSessionsStore.getState();

    const childStore = {
      getState: () => ({ session: [], message: {}, part: {}, session_status: {} }),
      setState: () => {},
    };
    const childStores = { children: new Map(), ensureChild: () => childStore, getChild: () => childStore };
    setActionRefs(childStores, () => projectDirectory);
    setOptimisticRefs(() => {}, () => {});
    opencodeClient.moveSession = async (sessionID, directory) => {
      moves.push({ sessionID, directory });
    };
    opencodeClient.getDirectoryAvailability = async (directory) => {
      probes.push(directory);
      return availability;
    };
    useProjectsStore.setState({
      projects: [{ id: 'project-main', path: projectDirectory, label: 'Main' }],
      activeProjectId: 'project-main',
    });
    useSessionUIStore.setState({
      currentSessionId: null,
      currentSessionDirectory: null,
      worktreeMetadata: new Map(),
      newSessionDraft: { open: false, directoryOverride: null, parentID: null },
    });
  });

  afterEach(() => {
    opencodeClient.getDirectoryAvailability = originalGetDirectoryAvailability;
    opencodeClient.moveSession = originalMoveSession;
    useProjectsStore.setState({ projects: originalProjects, activeProjectId: originalActiveProjectId });
    useDirectoryStore.setState(originalDirectoryState, true);
    useGlobalSessionsStore.setState(originalGlobalState, true);
    opencodeClient.setDirectory(originalClientDirectory ?? undefined);
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null, worktreeMetadata: new Map() });
  });

  test('leaves a missing worktree session in place on activation and does not probe or relocate it', async () => {
    const root = worktreeSession('root', missingWorktree);
    useGlobalSessionsStore.setState({ activeSessions: [root], archivedSessions: [] });

    useSessionUIStore.getState().setCurrentSession('root', missingWorktree);
    await settle();

    expect(probes).toEqual([]);
    expect(moves).toEqual([]);
    expect(useSessionUIStore.getState().currentSessionDirectory).toBe(missingWorktree);
    expect(useSessionUIStore.getState().getDirectoryForSession('root')).toBe(missingWorktree);
  });

  test('never probes a session that lives in its project root or in a managed chat directory', async () => {
    const chatDirectory = '/Users/tester/.config/openchamber/chats/2026-09-05/session-abc';
    useGlobalSessionsStore.setState({
      activeSessions: [worktreeSession('in-root', projectDirectory), worktreeSession('chat', chatDirectory)],
      archivedSessions: [],
    });

    useSessionUIStore.getState().setCurrentSession('in-root', projectDirectory);
    await settle();
    useSessionUIStore.getState().setCurrentSession('chat', chatDirectory);
    await settle();

    expect(probes).toEqual([]);
    expect(moves).toEqual([]);
  });
});

describe('send does not wait for session knowledge before showing the message', () => {
  let originalSendMessage;
  let originalFetch;
  let getSession;

  beforeEach(() => {
    getSession = spyOn(opencodeClient, 'getSession').mockResolvedValue({ agent: 'build' });
    originalSendMessage = opencodeClient.sendMessage;
    originalFetch = globalThis.fetch;
    useConfigStore.setState({ isConnected: true });
    useSessionGoalArmStore.getState().setArmed(false, null);
  });

  afterEach(() => {
    getSession.mockRestore();
    opencodeClient.sendMessage = originalSendMessage;
    globalThis.fetch = originalFetch;
  });

  test('inserts the user message before the knowledge write finishes, and sends the prompt after it', async () => {
    let state = { session: [], message: {}, part: {}, session_status: {} };
    const childStore = {
      getState: () => state,
      setState: (patch) => { state = { ...state, ...patch }; },
    };
    setActionRefs({ children: new Map(), ensureChild: () => childStore, getChild: () => childStore }, () => '/repo');
    const added = [];
    setOptimisticRefs((input) => { added.push(input.message); }, () => {});

    const sendCalls = [];
    opencodeClient.sendMessage = async (params) => {
      sendCalls.push(params);
      return 'msg';
    };
    let finishWrite = null;
    const writes = [];
    globalThis.fetch = async (input, init) => {
      const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url;
      if (url.includes('/api/config/settings')) {
        return Response.json({ responseStyleEnabled: true, responseStylePreset: 'concise' });
      }
      if (url.includes('/api/session-knowledge/sync')) {
        writes.push(JSON.parse(init.body));
        return new Promise((resolve) => {
          finishWrite = () => resolve(Response.json({ synced: true }));
        });
      }
      return Response.json({});
    };

    const sending = useSessionUIStore.getState().sendMessage(
      'hello',
      'provider-a',
      'model-a',
      undefined,
      undefined,
      undefined,
      undefined,
      undefined,
      'normal',
      { target: { runtimeKey: getRuntimeKey(), sessionId: 'session-knowledge', directory: '/repo' } },
    );
    for (let tick = 0; tick < 50 && (added.length === 0 || !finishWrite); tick += 1) {
      await new Promise((resolve) => setTimeout(resolve, 0));
    }

    // The bubble is already there; the prompt request waits for the write.
    expect(added.map((message) => message.role)).toEqual(['user']);
    expect(writes).toHaveLength(1);
    expect(JSON.stringify(writes[0])).toContain('Keep replies short.');
    expect(sendCalls).toHaveLength(0);

    finishWrite();
    await sending;

    // The knowledge lives in the session's instruction entries, never in a message.
    expect(added.map((message) => message.role)).toEqual(['user']);
    expect(sendCalls).toHaveLength(1);
    expect(sendCalls[0].messageId).toBe(added[0].id);
    expect(sendCalls[0].context).toBeUndefined();
  });

  test('does not send when the runtime changes during the knowledge write', async () => {
    let state = { session: [], message: {}, part: {}, session_status: {} };
    const childStore = {
      getState: () => state,
      setState: (patch) => { state = { ...state, ...patch }; },
    };
    setActionRefs({ children: new Map(), ensureChild: () => childStore, getChild: () => childStore }, () => '/repo');
    setOptimisticRefs(() => {}, () => {});

    const originalSendMessage = opencodeClient.sendMessage;
    const originalApiBaseUrl = getRuntimeApiBaseUrl();
    const originalRuntimeKey = getRuntimeKey();
    let finishKnowledge;
    const knowledgeSync = new Promise((resolve) => { finishKnowledge = resolve; });
    const sendCalls = [];
    opencodeClient.sendMessage = async (params) => {
      sendCalls.push(params);
      return 'msg';
    };

    try {
      const sending = routeMessage({
        runtimeKey: originalRuntimeKey,
        sessionId: 'session-knowledge',
        directory: '/repo',
        content: 'hello',
        providerID: 'provider-a',
        modelID: 'model-a',
        ready: knowledgeSync,
      });
      await new Promise((resolve) => setTimeout(resolve, 0));
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-change.invalid', runtimeKey: 'runtime-changed' });
      finishKnowledge();
      await expect(sending).rejects.toThrow('runtime changed');
      expect(sendCalls).toHaveLength(0);
    } finally {
      opencodeClient.sendMessage = originalSendMessage;
      switchRuntimeEndpoint({ apiBaseUrl: originalApiBaseUrl, runtimeKey: originalRuntimeKey });
    }
  });

  test('keeps the draft and dispatched session when the runtime changes during materialisation', async () => {
    const originalCreateSession = opencodeClient.createSession;
    const originalGetSdkClient = opencodeClient.getSdkClient;
    const originalGetScopedSdkClient = opencodeClient.getScopedSdkClient;
    const originalFetch = globalThis.fetch;
    const originalApiBaseUrl = getRuntimeApiBaseUrl();
    const originalRuntimeKey = getRuntimeKey();
    const previousDraft = useSessionUIStore.getState().newSessionDraft;
    const removedSessions = [];
    switchRuntimeEndpoint({ apiBaseUrl: 'https://cleanup-owner.test', runtimeKey: originalRuntimeKey });
    opencodeClient.reconnectToRuntimeBaseUrl();
    const oldSdkClient = {};
    let currentSdkClient = oldSdkClient;
    opencodeClient.getSdkClient = () => currentSdkClient;
    opencodeClient.getScopedSdkClient = () => currentSdkClient;
    globalThis.fetch = async (input, init) => {
      const method = init?.method ?? (input instanceof Request ? input.method : 'GET');
      if (method === 'DELETE') removedSessions.push(String(input instanceof Request ? input.url : input).split('/').pop());
      return new Response(null, { status: 204 });
    };
    let finishCreate;
    opencodeClient.createSession = async () => {
      await new Promise((resolve) => { finishCreate = resolve; });
      return { id: 'session-created-on-old-runtime', directory: '/repo', metadata: {} };
    };
    useSessionUIStore.setState({
      newSessionDraft: {
        ...previousDraft,
        open: true,
        target: 'project',
        directoryOverride: '/repo',
        preserveDirectoryOverride: true,
      },
    });

    try {
      const materialising = materializeOpenDraftSession({ providerID: 'provider-a', modelID: 'model-a' }, undefined, originalRuntimeKey);
      for (let tick = 0; tick < 50 && !finishCreate; tick += 1) {
        await new Promise((resolve) => setTimeout(resolve, 0));
      }
      switchRuntimeEndpoint({ apiBaseUrl: 'https://runtime-change.invalid', runtimeKey: 'runtime-changed' });
      currentSdkClient = { session: { remove: async () => undefined } };
      finishCreate();
      await expect(materialising).rejects.toThrow('runtime changed');
      expect(useSessionUIStore.getState().newSessionDraft.open).toBe(true);
      expect(removedSessions).toEqual([]);
    } finally {
      opencodeClient.createSession = originalCreateSession;
      opencodeClient.getSdkClient = originalGetSdkClient;
      opencodeClient.getScopedSdkClient = originalGetScopedSdkClient;
      globalThis.fetch = originalFetch;
      useSessionUIStore.setState({ newSessionDraft: previousDraft });
      switchRuntimeEndpoint({ apiBaseUrl: originalApiBaseUrl, runtimeKey: originalRuntimeKey });
      opencodeClient.reconnectToRuntimeBaseUrl();
    }
  });
});

describe('setSessionDirectory and the model list', () => {
  const originalLoaded = useConfigStore.getState().providersLoaded;
  const originalProjects = useProjectsStore.getState().projects;
  const originalDirectory = useDirectoryStore.getState().currentDirectory;
  const originalClientDirectory = opencodeClient.getDirectory();

  beforeEach(() => {
    useDirectoryStore.setState({ currentDirectory: '/projects/gone' });
    useProjectsStore.setState({ projects: [{ id: 'gone', path: '/projects/gone' }, { id: 'hortai', path: '/projects/hortai' }] });
    useSessionUIStore.setState({ currentSessionId: 'session-a', currentSessionDirectory: '/projects/gone' });
  });

  afterEach(() => {
    useConfigStore.setState({ providersLoaded: originalLoaded });
    useProjectsStore.setState({ projects: originalProjects });
    useDirectoryStore.setState({ currentDirectory: originalDirectory });
    opencodeClient.setDirectory(originalClientDirectory);
    useSessionUIStore.setState({ currentSessionId: null, currentSessionDirectory: null });
  });

  for (const providersLoaded of [false, true]) {
    test(`[issue-7951] the app follows the open session to its new folder, model list ${providersLoaded ? 'loaded' : 'not loaded'}`, () => {
      useConfigStore.setState({ providersLoaded });
      useSessionUIStore.getState().setSessionDirectory('session-a', '/projects/hortai');
      expect(useSessionUIStore.getState().currentSessionDirectory).toBe('/projects/hortai');
      expect(useDirectoryStore.getState().currentDirectory).toBe('/projects/hortai');
      expect(opencodeClient.getDirectory()).toBe('/projects/hortai');
      // The folder the next launch starts in, so it does not go back to the one the session left.
      expect(getDeferredSafeStorage().getItem('lastDirectory')).toBe('/projects/hortai');
    });
  }

  test('another session changes nothing', () => {
    useConfigStore.setState({ providersLoaded: false });
    useSessionUIStore.getState().setSessionDirectory('session-b', '/projects/hortai');
    expect(useDirectoryStore.getState().currentDirectory).toBe('/projects/gone');
  });
});
