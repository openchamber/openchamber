import { afterEach, beforeEach, describe, expect, jest, test } from 'bun:test';

import { startSpaceCreation, type SpaceModelAccess } from './space-creation';
import { draftSpaceTarget, isSpaceCreationRequest, panelContentDirectory, resetSpaceCreationRequests } from './space-creation-requests';
import { spaceModelRefusal } from './space-model-access';
import type { SpaceEntry } from './spaces-api';
import { useSpacesStore } from './spaces-store';
import { isDraftSendWaiting, waitForPendingDraftWorktreeRequest } from '@/lib/worktrees/pendingDraftWorktree';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { installRuntimeEndpointReset } from '@/apps/runtimeEndpointReset';
import { captureRuntimeInstance, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';

const ID = 'a1b2c3d4e5f6';
const PROJECT = '/home/me/app';
const DIRECTORY = `/spaces/${ID}/app`;
const OUTSIDE = `/spaces/${ID}/app\\..\\..\\..\\home\\me`;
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
  isCurrentVisit: captureRuntimeInstance(),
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

  test('a ready step whose folder lies outside the space holds the waiting message until the host\'s list names the folder, through a failed read', async () => {
    host({ status: 200, body: {} }, null, null, `/spaces/${ID}/mono/packages/app`, 1);
    await start();
    const { requestId, outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/app\\..\\..\\..\\home\\me` });
    expect(draftSpaceTarget(requestId, useSpacesStore.getState().journey)).toEqual({ kind: 'preparing' });
    expect(await outcome).toEqual({ directory: `/spaces/${ID}/mono/packages/app` });
  });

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

  test('a ready step whose folder lies outside the space returns the waiting message when the host\'s list cannot be read', async () => {
    host({ status: 200, body: {} }, null, null, `/spaces/${ID}/mono/packages/app`, 3);
    await start();
    const { outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: `/spaces/${ID}/app\\..\\..\\..\\home\\me` });
    expect(await outcome).toEqual({ error: 'refused' });
  });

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

// A creation belongs to the server visit it was started in. These switch the
// window with the app's own reset on each switch.
describe('a space creation across a server switch', () => {
  const originalWindow = Object.getOwnPropertyDescriptor(globalThis, 'window');
  const homeKey = getRuntimeKey();
  let uninstall = () => {};
  // The host answers the creation with `created` and the list with `listed`.
  // The `held` one waits until `answer` is called. Every other request of the
  // switch gets nothing.
  const creationHost = (held: 'POST' | 'GET', created: SpaceEntry = entry, listed: SpaceEntry[] = []) => {
    let answer = () => {};
    const answered = new Promise<void>((resolve) => { answer = resolve; });
    let sent = () => {};
    const sending = new Promise<void>((resolve) => { sent = resolve; });
    const lists: string[] = [];
    globalThis.fetch = Object.assign(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = new URL(input instanceof Request ? input.url : String(input), 'http://host');
      if (url.pathname !== '/api/openchamber/spaces') return new Response(null, { status: 404 });
      const method = init?.method ?? 'GET';
      if (method === 'GET') lists.push(url.origin);
      if (method === held) {
        sent();
        await answered;
      }
      return method === 'POST' ? new Response(JSON.stringify(created), { status: 202 }) : new Response(JSON.stringify({ spaces: listed }), { status: 200 });
    }, originalFetch);
    return { answer, sending, lists };
  };

  beforeEach(() => {
    const events = new EventTarget();
    Object.defineProperty(globalThis, 'window', { configurable: true, value: { addEventListener: events.addEventListener.bind(events), removeEventListener: events.removeEventListener.bind(events), dispatchEvent: events.dispatchEvent.bind(events) } });
    uninstall = installRuntimeEndpointReset();
    useSpacesStore.getState().resetForRuntimeSwitch();
    useSessionUIStore.getState().closeNewSessionDraft();
  });
  afterEach(() => {
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    uninstall();
    if (originalWindow) Object.defineProperty(globalThis, 'window', originalWindow);
    else Reflect.deleteProperty(globalThis, 'window');
    globalThis.fetch = originalFetch;
  });

  for (const route of ['to another server', 'away and back'] as const) test(`a creation that answers after a switch ${route} registers no space and moves no draft`, async () => {
    const creation = creationHost('POST');
    const creating = start();
    await creation.sending;
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    creation.answer();
    expect(await creating).toBeNull();
    expect({ space: useSpacesStore.getState().journey?.get(ID) ?? null, draft: useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId ?? null })
      .toEqual({ space: null, draft: null });
  });

  // The switch ends the draft's wait for its space. The other server's draft is
  // left alone, and the first server's draft, back there, still holds the
  // request: its panels open in no folder of the project, and a send is refused
  // with the creation's reason, never sent to the project.
  test('a draft whose space is still being made when the window switches away and back keeps refusing to send', async () => {
    creationHost('POST').answer();
    await start();
    const { requestId, outcome } = waitingMessage();
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    expect(await outcome).toEqual({ error: 'Message was not sent because the runtime changed.' });
    const onOther = useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId ?? null;
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    expect({
      onOther,
      back: useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId,
      target: draftSpaceTarget(requestId, useSpacesStore.getState().journey),
      panel: panelContentDirectory(draftSpaceTarget(requestId, useSpacesStore.getState().journey), PROJECT),
      send: await waitForPendingDraftWorktreeRequest(requestId).then(() => 'sent', (error: Error) => error.message),
    }).toEqual({ onOther: null, back: requestId, target: { kind: 'unavailable' }, panel: null, send: 'refused' });
  });

  // A space that is ready keeps its request on the first server's draft: back
  // there, the draft's panels follow the space, as its send does, and never
  // the project, also when spaces were turned off on the other server.
  for (const route of ['away and back', 'away, with spaces turned off there, and back'] as const) test(`a draft whose space is ready keeps the space as its target after a switch ${route}`, async () => {
    creationHost('POST').answer();
    await start();
    const { requestId, outcome } = waitingMessage();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    expect(await outcome).toEqual({ directory: DIRECTORY });
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    if (route !== 'away and back') {
      resetSpaceCreationRequests();
      useSpacesStore.getState().forgetForSwitchOff();
    }
    switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
    expect({
      back: useSessionUIStore.getState().newSessionDraft.pendingWorktreeRequestId,
      panel: panelContentDirectory(draftSpaceTarget(requestId, useSpacesStore.getState().journey), PROJECT),
      send: await waitForPendingDraftWorktreeRequest(requestId),
    }).toEqual({ back: requestId, panel: null, send: DIRECTORY });
  });

  // A ready event can wake the creation just before a switch lands. Its next
  // step, confirming the folder or reading the access back, then asks the other
  // server nothing and does not hold the send back.
  for (const step of ['confirms its folder', 'reads its access back'] as const) test(`a creation whose ready event is followed by a switch before it ${step} asks the other server nothing`, async () => {
    const creation = creationHost('POST');
    creation.answer();
    if (step === 'reads its access back') await start([openai]);
    else await start();
    const { outcome } = waitingMessage();
    const ready = { spaceId: ID, step: 'ready' as const, failure: null };
    useSpacesStore.getState().noteProgress(step === 'confirms its folder' ? { ...ready, directory: OUTSIDE } : ready);
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
    expect(await outcome).toEqual({ error: 'Message was not sent because the runtime changed.' });
    expect(creation.lists).not.toContain('https://other.test');
  });

  test('a switch while the folder of a ready space is confirmed refuses the send at once and asks the other server nothing', async () => {
    const creation = creationHost('GET');
    try {
      await start();
      const { outcome } = waitingMessage();
      useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory: OUTSIDE });
      await creation.sending;
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      expect(await outcome).toEqual({ error: 'Message was not sent because the runtime changed.' });
      expect(creation.lists).not.toContain('https://other.test');
    } finally {
      creation.answer();
    }
  });

  // A space can report ready while the creation still reads the list for its
  // access, or waits for its setup commands. A switch then ends the wait at
  // once, and back on the first server the draft is refused, not sent while
  // setup still runs.
  for (const step of ['its access is read back', 'its setup commands run'] as const) test(`a draft whose space is ready while ${step} stops waiting at a switch`, async () => {
    const setup = step === 'its setup commands run';
    const running = { ...entry, state: 'running' as const, step: null, setup: setup ? { state: 'running' as const, index: 0, total: 1, command: 'npm ci' } : null };
    const creation = creationHost('GET', { ...entry, setup: setup ? { state: 'queued', total: 1 } : null }, [running]);
    try {
      if (setup) await start([], { commands: ['npm ci'], waitBeforeSending: true });
      else await start([openai]);
      const { requestId, outcome } = waitingMessage();
      useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
      if (setup) useSpacesStore.getState().applyJourney([running], useSpacesStore.getState().progressRevision);
      for (let turn = 0; turn < 20; turn += 1) await Promise.resolve();
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'server:other', clientToken: null });
      expect(await outcome).toEqual({ error: 'Message was not sent because the runtime changed.' });
      switchRuntimeEndpoint({ apiBaseUrl: '', runtimeKey: homeKey, clientToken: null });
      expect(await waitForPendingDraftWorktreeRequest(requestId).then(() => 'sent', (error: Error) => error.message)).toBe('refused');
    } finally {
      creation.answer();
    }
  });
});
