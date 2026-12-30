import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

import { startSpaceCreation, type SpaceModelAccess } from './space-creation';
import { draftSpaceTarget, isSpaceCreationRequest } from './space-creation-requests';
import { spaceModelRefusal } from './space-model-access';
import type { SpaceEntry } from './spaces-api';
import { useSpacesStore } from './spaces-store';
import { isDraftSendWaiting, waitForPendingDraftWorktreeRequest } from '@/lib/worktrees/pendingDraftWorktree';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { onIdleClock } from '@/test/idle-clock';

const ID = 'a1b2c3d4e5f6';
const PROJECT = '/home/me/app';
const DIRECTORY = `/spaces/${ID}/app`;
const originalFetch = globalThis.fetch;

const entry: SpaceEntry = {
  id: ID,
  name: 'Fix login',
  placeId: 'docker', machine: null,
  projectDirectory: PROJECT,
  projectFolder: { path: PROJECT, found: null },
  directory: DIRECTORY,
  state: 'preparing',
  stoppedIdle: false,
  step: 'checking_place',
  failure: null,
  network: { mode: 'allowlist', domains: [] },
  grants: [],
  access: null,
  needsAccess: [],
  accessFailures: [],
  damage: null,
  setup: null,
};

const openai: SpaceModelAccess = { kind: 'model', provider: 'openai', upstream: 'https://api.openai.com/v1', secret: { kind: 'env', name: 'OPENAI_API_KEY' } };

// The host: the creation answers the entry and carries the access; the list answers the space
// running in `listedDirectory` with the access given, or, when `grantAnswer` is a refusal, with that refusal listed.
// The first `failedLists` reads of the list answer 503.
const host = (grantAnswer: { status: number; body: { grant?: unknown; code?: string; message?: string } }, listedSetup: SpaceEntry['setup'] = null, createdSetup: SpaceEntry['setup'] = null, listedDirectory = DIRECTORY, failedLists = 0, listedState: SpaceEntry['state'] = 'running') => {
  const created: unknown[] = [];
  let carried = false;
  let listReads = 0;
  globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
    if ((init?.method ?? 'GET') === 'GET') {
      if (new URL(String(input), 'http://host').pathname === '/api/openchamber/spaces' && (listReads += 1) <= failedLists) {
        return new Response(JSON.stringify({ code: 'space_journey_failed', message: 'down' }), { status: 503 });
      }
      const given = carried && grantAnswer.status === 200 && grantAnswer.body.grant ? [grantAnswer.body.grant] : [];
      const accessFailures = carried && grantAnswer.status !== 200 ? [{ provider: 'openai', code: grantAnswer.body.code ?? '', message: grantAnswer.body.message ?? '' }] : [];
      const listed = { ...entry, directory: listedDirectory, state: listedState, step: null, grants: given, access: given.length > 0 ? 'granted' : null, accessFailures, setup: listedSetup };
      return new Response(JSON.stringify({ spaces: [listed] }), { status: 200 });
    }
    const body = String(init?.body);
    created.push(JSON.parse(body));
    carried = !body.includes('"grants":[]');
    return new Response(JSON.stringify({ ...entry, setup: createdSetup }), { status: 202 });
  }, originalFetch);
  return { created, listReads: () => listReads };
};

const start = (access: readonly SpaceModelAccess[] = [], setup = { commands: [] as string[], waitBeforeSending: false }) => startSpaceCreation({
  projectId: 'project-1',
  request: { projectDirectory: PROJECT, placeId: 'docker', name: 'Fix login', start: 'clean', network: { mode: 'allowlist', domains: [] } },
  setup,
  access,
  refusalMessage: 'refused',
});

// The draft's waiting message, as `materializeOpenDraftSession` waits for it.
const waitingMessage = () => {
  const requestId = useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId;
  if (!requestId) throw new Error('the draft waits for nothing');
  return { requestId, outcome: waitForPendingDraftWorktreeRequest(requestId).then((directory) => ({ directory }), (error: Error) => ({ error: error.message })) };
};

describe('startSpaceCreation', () => {
  beforeEach(() => {
    useSpacesStore.getState().resetForRuntimeSwitch();
    useSessionUIStore.getState().closeNewSessionDraft();
  });
  afterEach(() => { globalThis.fetch = originalFetch; });

  test('the group appears at once and the draft waits for the space, not a worktree', async () => {
    host({ status: 200, body: {} });
    await start();
    expect(useSpacesStore.getState().journey?.get(ID)?.state).toBe('preparing');
    const { requestId } = waitingMessage();
    expect(isSpaceCreationRequest(requestId)).toBe(true);
    expect(isDraftSendWaiting(requestId)).toBe(false);
  });

  test('the waiting message goes to the space once it is ready and its access given', async () => {
    const { created } = host({ status: 200, body: { grant: { kind: 'model', id: 'openai', provider: 'openai', upstream: openai.upstream, source: { kind: 'env', name: 'OPENAI_API_KEY' }, url: 'http://gatekeeper:8080/model/openai' } } });
    await start([openai]);
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    expect(await outcome).toEqual({ directory: DIRECTORY });
    // The access went with the creation; the host gave it, and nothing is listed as missing.
    expect(created).toMatchObject([{ grants: [openai] }]);
    expect(useSpacesStore.getState().journey?.get(ID)?.accessFailures).toEqual([]);
  });

  test('the waiting message goes to the folder the ready space names, for a project in a subfolder of its repository', async () => {
    host({ status: 200, body: {} });
    await start();
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/mono/packages/app` });
    expect(await outcome).toEqual({ directory: `/spaces/${ID}/mono/packages/app` });
  });

  test('the waiting message goes to a copied folder whose name holds a literal percent sequence', async () => {
    host({ status: 200, body: {} });
    await start();
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/mono/packages/app%20demo` });
    expect(await outcome).toEqual({ directory: `/spaces/${ID}/mono/packages/app%20demo` });
  });

  test('a ready step whose folder lies outside the space holds the waiting message until the host\'s list names the folder, through a failed read', onIdleClock(async () => {
    host({ status: 200, body: {} }, null, null, `/spaces/${ID}/mono/packages/app`, 1);
    await start();
    const { requestId, outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/app\\..\\..\\..\\home\\me` });
    expect(draftSpaceTarget(requestId, useSpacesStore.getState().journey)).toEqual({ kind: 'preparing' });
    expect(await outcome).toEqual({ directory: `/spaces/${ID}/mono/packages/app` });
  }));

  test('a ready step whose folder lies outside the space never sends the waiting message to the creation\'s own folder while the host still lists the space as being made', async () => {
    host({ status: 200, body: {} }, null, null, DIRECTORY, 0, 'preparing');
    await start();
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/app\\..\\..\\..\\home\\me` });
    await new Promise<void>((resolve) => {
      const stop = useSpacesStore.subscribe((state) => {
        if (state.journey?.get(ID)?.state !== 'preparing') return;
        stop();
        resolve();
      });
    });
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'failed', failure: { code: 'docker_daemon_unreachable', message: 'down' } });
    expect(await outcome).toEqual({ error: 'refused' });
  });

  test('a runtime switch between two reads of the list returns the waiting message and reads nothing from the next runtime', async () => {
    const listed = host({ status: 200, body: {} }, null, null, `/spaces/${ID}/mono/packages/app`, 1);
    await start();
    const { outcome } = waitingMessage();
    jest.useFakeTimers();
    try {
      useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/app\\..\\..\\..\\home\\me` });
      // The first read fails, and the creation waits on the paused clock before the next one.
      for (let turn = 0; turn < 100; turn += 1) await Promise.resolve();
      expect(listed.listReads()).toBe(1);
      useSpacesStore.getState().resetForRuntimeSwitch();
      jest.advanceTimersByTime(1_000);
      expect(await outcome).toEqual({ error: 'refused' });
      expect(listed.listReads()).toBe(1);
      expect(useSpacesStore.getState().journey).toBeNull();
    } finally {
      jest.useRealTimers();
    }
  });

  test('a ready step whose folder lies outside the space returns the waiting message when the host\'s list cannot be read', onIdleClock(async () => {
    host({ status: 200, body: {} }, null, null, `/spaces/${ID}/mono/packages/app`, 3);
    await start();
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/app\\..\\..\\..\\home\\me` });
    expect(await outcome).toEqual({ error: 'refused' });
  }));

  test('a draft that had not sent yet stays where the user types, and finds the space when it sends', async () => {
    host({ status: 200, body: {} });
    await start();
    const { requestId } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    await waitForPendingDraftWorktreeRequest(requestId);
    // Moving the draft would move the composer to another directory's draft and hide the text.
    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(PROJECT);
    expect(useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId).toBe(requestId);
    expect(await waitForPendingDraftWorktreeRequest(requestId)).toBe(DIRECTORY);
  });

  test('the draft\'s terminal opens nowhere while the space is made, and in the space once it runs', async () => {
    host({ status: 200, body: {} });
    await start();
    const { requestId, outcome } = waitingMessage();
    const terminal = () => draftSpaceTarget(requestId, useSpacesStore.getState().journey);
    expect(terminal()).toEqual({ kind: 'preparing' });
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    await outcome;
    // The draft still stands on the project's folder, and the terminal goes to the space anyway.
    expect(useSessionUIStore.getState().newSessionDraft.directoryOverride).toBe(PROJECT);
    expect(terminal()).toEqual({ kind: 'ready', directory: DIRECTORY });
    // A draft waiting for a worktree, or for nothing, keeps its own terminal.
    expect(draftSpaceTarget(null, useSpacesStore.getState().journey)).toBeNull();
    expect(draftSpaceTarget('worktree_1_abc', useSpacesStore.getState().journey)).toBeNull();
  });

  test('a failed creation leaves the draft\'s terminal to the project', async () => {
    host({ status: 200, body: {} });
    await start();
    const { requestId, outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'failed', failure: { code: 'docker_daemon_unreachable', message: 'down' } });
    await outcome;
    expect(draftSpaceTarget(requestId, useSpacesStore.getState().journey)).toBeNull();
  });

  test('a failed creation gives the message back, and the draft no longer points at the space', async () => {
    host({ status: 200, body: {} });
    await start([openai]);
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'failed', failure: { code: 'docker_daemon_unreachable', message: 'down' } });
    expect(await outcome).toEqual({ error: 'refused' });
    expect(useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId).toBeNull();
  });

  test('a space that leaves the list, or a list that is gone, gives the message back', async () => {
    host({ status: 200, body: {} });
    await start();
    const first = waitingMessage().outcome;
    useSpacesStore.getState().applyJourney([], useSpacesStore.getState().progressRevision);
    expect(await first).toEqual({ error: 'refused' });

    useSessionUIStore.getState().closeNewSessionDraft();
    await start();
    const second = waitingMessage().outcome;
    useSpacesStore.getState().resetForRuntimeSwitch();
    expect(await second).toEqual({ error: 'refused' });
  });

  test('a read that began before the creation does not drop its group', async () => {
    host({ status: 200, body: {} });
    const before = useSpacesStore.getState().progressRevision;
    await start();
    useSpacesStore.getState().applyJourney([], before);
    expect(useSpacesStore.getState().journey?.get(ID)?.state).toBe('preparing');
  });

  test('a message on a model the space was not given is refused while the draft still waits', async () => {
    host({ status: 200, body: {} });
    await start([openai]);
    const { requestId } = waitingMessage();
    expect(spaceModelRefusal({ requestId, directory: PROJECT }, 'google')).toEqual({ spaceId: ID, providerId: 'google', reason: 'not_granted' });
    expect(spaceModelRefusal({ requestId, directory: PROJECT }, 'openai')).toBeNull();
  });

  test('once ready, the list the host read after giving access decides', async () => {
    host({ status: 200, body: { grant: { kind: 'model', id: 'openai', provider: 'openai', upstream: openai.upstream, source: { kind: 'env', name: 'OPENAI_API_KEY' }, url: 'http://gatekeeper:8080/model/openai' } } });
    await start([openai]);
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    await outcome;
    expect(spaceModelRefusal({ requestId: null, directory: DIRECTORY }, 'openai')).toBeNull();
    expect(useSpacesStore.getState().journey?.get(ID)?.grants).toHaveLength(1);
    expect(spaceModelRefusal({ requestId: null, directory: DIRECTORY }, 'google')).toEqual({ spaceId: ID, providerId: 'google', reason: 'not_granted' });
    expect(spaceModelRefusal({ requestId: null, directory: PROJECT }, 'google')).toBeNull();
  });

  test('access that could not be given holds the message back and stays on the group', async () => {
    host({ status: 400, body: { code: 'secret_source_missing', message: 'OPENAI_API_KEY is not set' } });
    await start([openai]);
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    expect(await outcome).toEqual({ error: 'refused' });
    expect(useSpacesStore.getState().journey?.get(ID)?.accessFailures).toEqual([{ provider: 'openai', code: 'secret_source_missing', message: 'OPENAI_API_KEY is not set' }]);
  });

  test('the setup commands travel with the request, and the message does not wait for them by default', async () => {
    const { created } = host({ status: 200, body: {} }, { state: 'running', index: 0, total: 1, command: 'npm ci' });
    await start([], { commands: ['npm ci'], waitBeforeSending: false });
    expect(created).toEqual([{ projectDirectory: PROJECT, placeId: 'docker', name: 'Fix login', start: 'clean', network: { mode: 'allowlist', domains: [] }, setupCommands: ['npm ci'], grants: [] }]);
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    expect(await outcome).toEqual({ directory: DIRECTORY });
  });

  test('with the project\'s wait setting the message waits for the setup commands, and goes when they ended, failed or not', async () => {
    host({ status: 200, body: {} }, null, { state: 'queued', total: 1 });
    await start([], { commands: ['npm ci'], waitBeforeSending: true });
    const { requestId, outcome } = waitingMessage();
    let settled = false;
    void outcome.then(() => { settled = true; });
    const running = { ...entry, state: 'running' as const, step: null, setup: { state: 'running' as const, index: 0, total: 1, command: 'npm ci' } };
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    useSpacesStore.getState().applyJourney([running], useSpacesStore.getState().progressRevision);
    await new Promise((resolve) => { setTimeout(resolve, 20); });
    expect(settled).toBe(false);
    useSpacesStore.getState().applyJourney([{ ...running, setup: { state: 'failed', index: 0, total: 1, command: 'npm ci', exitCode: 1, timedOut: false, startedAt: null, finishedAt: null } }], useSpacesStore.getState().progressRevision);
    expect(await outcome).toEqual({ directory: DIRECTORY });
    expect(isSpaceCreationRequest(requestId)).toBe(true);
  });

  test('a host that did not say it will run the setup commands is not waited for, whatever the wait setting', async () => {
    host({ status: 200, body: {} });
    await start([], { commands: ['npm ci'], waitBeforeSending: true });
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    expect(await outcome).toEqual({ directory: DIRECTORY });
  });
});
