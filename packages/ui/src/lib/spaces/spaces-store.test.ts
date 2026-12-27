import React, { act } from 'react';
import { createRoot } from 'react-dom/client';
import { afterEach, beforeEach, describe, expect, test } from 'bun:test';
import { installHookTestDom } from '@/components/session/sidebar/test-utils/testDom';
import { getSpaceMark, isDirectoryOfKnownSpace, isSpaceDirectoryStopped, knownSpaceIds, refreshSpacesJourney, spaceIdsGone, spaceMarkSchema, spacesOfProject, spacesWithoutProject, useSidebarSpaces, useSpacesStore, type SpaceMark } from './spaces-store';
import type { SpaceEntry } from './spaces-api';
import { startIdleClock } from '@/test/idle-clock';

let restoreClock: () => void = () => undefined;
beforeEach(() => { restoreClock = startIdleClock(); });
afterEach(() => restoreClock());

const ID = 'a1b2c3d4e5f6';
const mark = (state: SpaceMark['state'] = 'complete'): SpaceMark => ({ id: ID, name: 'One', state, projectDirectory: '/home/me/app', directory: `/spaces/${ID}/app` });

describe('useSpacesStore', () => {
  beforeEach(() => useSpacesStore.getState().resetForRuntimeSwitch());

  test('holds the marks of the last complete list, and answers whether any space exists', () => {
    expect(useSpacesStore.getState().spaces.size).toBe(0);
    useSpacesStore.getState().applyMarks([mark()]);
    expect(useSpacesStore.getState().spaces.size).toBe(1);
    expect(getSpaceMark(ID)?.name).toBe('One');
    useSpacesStore.getState().applyMarks([]);
    expect(useSpacesStore.getState().spaces.size).toBe(0);
  });

  test('a lost stream marks the space stale; a stream back changes nothing until a read answers', () => {
    useSpacesStore.getState().applyMarks([mark()]);
    useSpacesStore.getState().noteStream(ID, 'disconnected');
    expect(getSpaceMark(ID)?.state).toBe('stale');
    useSpacesStore.getState().noteStream(ID, 'connected');
    expect(getSpaceMark(ID)?.state).toBe('stale');
    useSpacesStore.getState().noteReachable(ID);
    expect(getSpaceMark(ID)?.state).toBe('complete');
    // An unknown space is not invented by a stream announcement.
    useSpacesStore.getState().noteStream('0f0f0f0f0f0f', 'disconnected');
    expect(useSpacesStore.getState().spaces.size).toBe(1);
  });

  test('a runtime switch forgets every space', () => {
    useSpacesStore.getState().applyMarks([mark('partial')]);
    useSpacesStore.getState().resetForRuntimeSwitch();
    expect(useSpacesStore.getState().spaces.size).toBe(0);
  });

  test('parses the mark the host sends, with its optional fields defaulted', () => {
    expect(spaceMarkSchema.parse({ id: ID, state: 'unknown' })).toEqual({ id: ID, name: '', state: 'unknown', projectDirectory: null, directory: null });
    expect(spaceMarkSchema.safeParse({ id: 'short', state: 'complete' }).success).toBe(false);
    expect(spaceMarkSchema.safeParse({ id: ID, state: 'weird' }).success).toBe(false);
  });
});

describe('the journey list and creation progress', () => {
  const originalFetch = globalThis.fetch;
  const entry = (overrides: Partial<SpaceEntry> = {}): SpaceEntry => ({
    id: ID,
    name: 'One',
    placeId: 'docker', machine: null,
    projectDirectory: '/home/me/app',
    projectFolder: { path: '/home/me/app', found: true },
    directory: `/spaces/${ID}/app`,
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
    ...overrides,
  });
  test('a task-title event survives an older journey read and is forgotten on runtime switch', () => {
    const store = useSpacesStore.getState();
    store.resetForRuntimeSwitch();
    store.applyMarks([mark()]);
    store.applyJourney([entry()], 0);
    const baseline = useSpacesStore.getState().progressRevision;
    store.noteTaskTitle(ID, { title: 'User task', by: 'user' });
    store.applyJourney([entry({ taskTitle: { title: 'Old agent task', by: 'agent' } })], baseline);
    expect(useSpacesStore.getState().journey?.get(ID)?.taskTitle).toEqual({ title: 'User task', by: 'user' });
    expect(getSpaceMark(ID)?.taskTitle).toEqual({ title: 'User task', by: 'user' });
    store.applyJourney([entry({ taskTitle: { title: 'New host task', by: 'user' } })], useSpacesStore.getState().progressRevision);
    expect(useSpacesStore.getState().journey?.get(ID)?.taskTitle?.title).toBe('New host task');
    store.resetForRuntimeSwitch();
    expect(useSpacesStore.getState().journey).toBeNull();
    expect(getSpaceMark(ID)).toBeNull();
  });
  test('a directory of a space the list says is stopped or gone is stopped; anything unknown is not', () => {
    const directory = `/spaces/${ID}/app/src`;
    expect(isSpaceDirectoryStopped(directory)).toBe(false);
    useSpacesStore.getState().applyJourney([entry({ state: 'exited', step: null })], 0);
    expect(isSpaceDirectoryStopped(directory)).toBe(true);
    expect(isSpaceDirectoryStopped('/home/me/app')).toBe(false);
    useSpacesStore.getState().applyJourney([entry({ state: 'missing', step: null })], 0);
    expect(isSpaceDirectoryStopped(directory)).toBe(true);
    useSpacesStore.getState().applyJourney([entry({ state: 'running', step: null })], 0);
    expect(isSpaceDirectoryStopped(directory)).toBe(false);
    useSpacesStore.getState().applyJourney([entry()], 0);
    expect(isSpaceDirectoryStopped(directory)).toBe(false);
  });

  test('a space directory seeds from the cache only while a list knows the space; a space that left both lists is gone', () => {
    const directory = `/spaces/${ID}/app`;
    expect(isDirectoryOfKnownSpace('/home/me/app')).toBe(true);
    expect(isDirectoryOfKnownSpace(null)).toBe(true);
    expect(isDirectoryOfKnownSpace(directory)).toBe(false);
    useSpacesStore.getState().applyMarks([mark()]);
    expect(isDirectoryOfKnownSpace(directory)).toBe(true);
    useSpacesStore.getState().applyMarks([]);
    expect(isDirectoryOfKnownSpace(directory)).toBe(false);
    useSpacesStore.getState().applyJourney([entry()], 0);
    expect(isDirectoryOfKnownSpace(directory)).toBe(true);
    const known = knownSpaceIds(useSpacesStore.getState());
    expect([...known]).toEqual([ID]);
    expect(spaceIdsGone(known, new Set())).toEqual([ID]);
    expect(spaceIdsGone(new Set(), known)).toEqual([]);
    expect(spaceIdsGone(known, known)).toEqual([]);
  });

  // One list answer the test releases by hand, so a progress event can land while the read is out.
  const heldList = () => {
    let release: (spaces: SpaceEntry[]) => void = () => undefined;
    const answered = new Promise<SpaceEntry[]>((resolve) => { release = resolve; });
    globalThis.fetch = Object.assign(
      async () => new Response(JSON.stringify({ spaces: await answered }), { status: 200 }),
      originalFetch,
    );
    return (spaces: SpaceEntry[]) => release(spaces);
  };

  beforeEach(() => useSpacesStore.getState().resetForRuntimeSwitch());
  afterEach(() => { globalThis.fetch = originalFetch; });

  test('a step moves a known space on; an unknown space is not invented', () => {
    useSpacesStore.getState().applyJourney([entry()], 0);
    expect(useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'bringing_code', failure: null })).toBe(true);
    expect(useSpacesStore.getState().journey?.get(ID)).toMatchObject({ state: 'preparing', step: 'bringing_code' });
    expect(useSpacesStore.getState().noteProgress({ spaceId: '0f0f0f0f0f0f', step: 'creating', failure: null })).toBe(false);
    expect(useSpacesStore.getState().journey?.size).toBe(1);
  });

  test('ready runs the space; failed keeps the failure to show', () => {
    useSpacesStore.getState().applyJourney([entry()], 0);
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null });
    expect(useSpacesStore.getState().journey?.get(ID)).toMatchObject({ state: 'running', step: null });
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'failed', failure: { code: 'place_unavailable', message: 'Docker is not running.' } });
    expect(useSpacesStore.getState().journey?.get(ID)).toMatchObject({ state: 'failed', failure: { code: 'place_unavailable' } });
  });

  test('a step moves the space to a folder of its own only', () => {
    useSpacesStore.getState().applyJourney([entry()], 0);
    // A host that does not keep a space from announcing steps forwards whatever the space sends.
    for (const directory of [
      '/home/me/app',
      `/spaces/${ID}/../../home/me/app`,
      '/spaces/0f0f0f0f0f0f/app',
      // The server reads a backslash as a separator, decodes a percent escape in a plain header and resolves dot segments before it routes.
      `/spaces/${ID}/app\\..\\..\\..\\home\\me`,
      `/spaces/${ID}/app\\..\\..\\0f0f0f0f0f0f\\app`,
      `/spaces/${ID}//..//..//home/me`,
      `/spaces/${ID}/app\\..\\..\\..\\home\\me `,
      `/spaces/${ID}/%2e%2e/%2e%2e/home/me`,
      `/spaces/${ID}/app%2f..%2f..%2f..%2fhome%2fme`,
      `/spaces/${ID}/a%2fb%2fc/../../../home/me`,
      `/home/../spaces/${ID}/app`,
    ]) {
      useSpacesStore.getState().applyJourney([entry()], useSpacesStore.getState().progressRevision);
      useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'giving_access', failure: null, directory });
      expect(useSpacesStore.getState().journey?.get(ID)?.directory).toBe(`/spaces/${ID}/app`);
      // A ready step whose folder the store cannot take leaves the folder to the host's list.
      useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory });
      expect(useSpacesStore.getState().journey?.get(ID)?.directory).toBeNull();
    }
    for (const directory of [`/spaces/${ID}/mono/packages/my app`, `/spaces/${ID}/mono/packages/app%20demo`, `/spaces/${ID}/mono/packages/app%20`]) {
      useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'ready', failure: null, directory });
      expect(useSpacesStore.getState().journey?.get(ID)?.directory).toBe(directory);
    }
  });

  test('a step announced while a read is out wins over that read\'s older answer', async () => {
    useSpacesStore.getState().applyJourney([entry()], 0);
    const release = heldList();
    const read = refreshSpacesJourney();
    useSpacesStore.getState().noteProgress({ spaceId: ID, step: 'bringing_code', failure: null });
    release([entry({ step: 'creating' })]);
    await read;
    expect(useSpacesStore.getState().journey?.get(ID)?.step).toBe('bringing_code');
  });

  test('a read that a runtime switch overtook is dropped', async () => {
    const release = heldList();
    const read = refreshSpacesJourney();
    useSpacesStore.getState().resetForRuntimeSwitch();
    release([entry()]);
    await read;
    expect(useSpacesStore.getState().journey).toBeNull();
  });

  test('a failed read keeps the last list', async () => {
    useSpacesStore.getState().applyJourney([entry()], 0);
    globalThis.fetch = Object.assign(
      async () => new Response(JSON.stringify({ code: 'place_unavailable', message: 'down' }), { status: 502 }),
      originalFetch,
    );
    expect(await refreshSpacesJourney().catch((error: Error) => error)).toMatchObject({ code: 'place_unavailable' });
    expect(useSpacesStore.getState().journey?.get(ID)?.name).toBe('One');
  });
});

describe('the grant dialog and access given through it', () => {
  beforeEach(() => useSpacesStore.getState().resetForRuntimeSwitch());

  test('a grant just given survives a read of the list that began before it', () => {
    const grant = { kind: 'model' as const, id: 'openai', provider: 'openai', upstream: 'https://api.openai.com/v1', source: { kind: 'typed' as const }, url: 'http://gatekeeper:8080/model/openai' };
    const running: SpaceEntry = {
      id: ID, name: 'One', placeId: 'docker', machine: null, projectDirectory: '/home/me/app', directory: `/spaces/${ID}/app`, projectFolder: { path: '/home/me/app', found: true }, state: 'running', stoppedIdle: false, step: null,
      failure: null, network: { mode: 'allowlist', domains: [] }, grants: [], access: 'needs_access', needsAccess: ['openai'], accessFailures: [], damage: null, setup: null,
    };
    useSpacesStore.getState().applyJourney([running], 0);
    const before = useSpacesStore.getState().progressRevision;
    useSpacesStore.getState().noteGrantGiven(ID, grant);
    expect(useSpacesStore.getState().journey?.get(ID)).toMatchObject({ grants: [grant], needsAccess: [] });
    // The older read answers last, without the grant: the grant stays.
    useSpacesStore.getState().applyJourney([running], before);
    expect(useSpacesStore.getState().journey?.get(ID)?.grants).toEqual([grant]);
    // A read that began after it is the host's word again.
    useSpacesStore.getState().applyJourney([{ ...running, needsAccess: [] }], useSpacesStore.getState().progressRevision);
    expect(useSpacesStore.getState().journey?.get(ID)?.grants).toEqual([]);
  });

  test('a grant for a provider takes that provider off the access the creation could not give', () => {
    const failure = (provider: string) => ({ provider, code: 'secret_source_missing', message: 'not set' });
    const running: SpaceEntry = {
      id: ID, name: 'One', placeId: 'docker', machine: null, projectDirectory: '/home/me/app', directory: `/spaces/${ID}/app`, projectFolder: { path: '/home/me/app', found: true }, state: 'running', stoppedIdle: false, step: null,
      failure: null, network: { mode: 'allowlist', domains: [] }, grants: [], access: null, needsAccess: [], accessFailures: [failure('openai'), failure('anthropic')], damage: null, setup: null,
    };
    useSpacesStore.getState().applyJourney([running], 0);
    useSpacesStore.getState().noteGrantGiven(ID, { kind: 'login', id: 'openai', provider: 'openai', method: 'chatgpt-browser', url: 'http://gatekeeper:8080/model/openai' });
    expect(useSpacesStore.getState().journey?.get(ID)?.accessFailures).toEqual([failure('anthropic')]);
  });

  test('opens on a space and a provider, and a runtime switch closes it', () => {
    useSpacesStore.getState().openAccessDialog(ID, 'openai');
    expect(useSpacesStore.getState().accessDialog).toEqual({ spaceId: ID, providerId: 'openai' });
    useSpacesStore.getState().openAccessDialog(ID);
    expect(useSpacesStore.getState().accessDialog).toEqual({ spaceId: ID, providerId: null });
    useSpacesStore.getState().resetForRuntimeSwitch();
    expect(useSpacesStore.getState().accessDialog).toBeNull();
  });
});

describe('the lists of spaces', () => {
  const space = (id: string, projectDirectory: string | null): SpaceEntry => ({
    id, name: id, placeId: 'docker', machine: null, projectDirectory, directory: projectDirectory ? `/spaces/${id}/app` : null, projectFolder: { path: projectDirectory ?? '/home/me/old', found: true },
    state: 'running', stoppedIdle: false, step: null, failure: null, network: null, grants: [], access: null, needsAccess: [], accessFailures: [], damage: null, setup: null,
  });
  const journey = new Map([
    ['aaaaaaaaaaaa', space('aaaaaaaaaaaa', '/home/me/app')],
    ['bbbbbbbbbbbb', space('bbbbbbbbbbbb', '/home/me/other')],
    ['cccccccccccc', space('cccccccccccc', null)],
    ['dddddddddddd', space('dddddddddddd', '/home/me/app/')],
  ]);

  test('a project lists its own spaces in the host\'s order, whatever the path\'s trailing slash', () => {
    expect(spacesOfProject(journey, '/home/me/app').map((entry) => entry.id)).toEqual(['aaaaaaaaaaaa', 'dddddddddddd']);
    expect(spacesOfProject(journey, '/home/me/app/').map((entry) => entry.id)).toEqual(['aaaaaaaaaaaa', 'dddddddddddd']);
    expect(spacesOfProject(journey, '/home/me/none')).toEqual([]);
    // A space with no project is no project's, not the one whose path is empty.
    expect(spacesOfProject(journey, '')).toEqual([]);
  });

  test('the spaces without a project are the ones the host resolved to none', () => {
    expect(spacesWithoutProject(journey).map((entry) => entry.id)).toEqual(['cccccccccccc']);
  });

  test('the sidebar opens a space in the folder the journey names, over a mark read while the code was on its way', async () => {
    const dom = installHookTestDom();
    const root = createRoot(dom.container);
    let shown: SpaceMark[] = [];
    const Harness = () => {
      shown = useSidebarSpaces();
      return null;
    };
    try {
      const store = useSpacesStore.getState();
      store.resetForRuntimeSwitch();
      store.applyMarks([mark()]);
      store.applyJourney([{ ...space(ID, '/home/me/app'), directory: `/spaces/${ID}/mono/packages/app` }], store.progressRevision);
      await act(async () => root.render(React.createElement(Harness)));
      expect(shown.map((entry) => entry.directory)).toEqual([`/spaces/${ID}/mono/packages/app`]);
    } finally {
      await act(async () => root.unmount());
      dom.restore();
      useSpacesStore.getState().resetForRuntimeSwitch();
    }
  });
});
