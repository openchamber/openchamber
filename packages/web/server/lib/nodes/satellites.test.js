import { describe, expect, it, vi } from 'vitest';

import { SEALED_PROJECT_FILES_ROUTE } from '../node-self/file-seal.js';
import { machineFilesNeedUpdate } from './file-sealing.js';
import { cloneUrlOf, createSatelliteBindings, satelliteViewsOf } from './satellites.js';

const IDENTITY = 'github.com/acme/app';
const NODE = { id: '0123456789ab', name: 'island', satellite: [] };
const READY = { identity: IDENTITY, directory: '/home/me/projects/app', state: 'ready', fetchedAt: '2026-12-06T10:00:00.000Z', error: null, prefix: '' };

const createSources = ({ filesBlocked = false, ignored = () => true, reported = null } = {}) => {
  const node = { ...NODE, satellite: [] };
  const calls = [];
  const sources = {
    known: async () => [node],
    update: vi.fn(async (nodeId, change) => {
      if (nodeId !== node.id) return null;
      Object.assign(node, change(node));
      return node;
    }),
    reported: () => reported,
    prepareMachineFileSeal: async () => async (payload) => ({ sealed: JSON.stringify(payload) }),
    callJson: vi.fn(async (_nodeId, call) => {
      calls.push(call);
      if (call.method === 'PUT') return { satellite: call.body.projects.map(({ identity }) => ({ ...READY, identity })) };
      return { written: JSON.parse(call.body.sealed).files.map((file) => file.path), kept: [] };
    }),
    readRemotes: async () => [{ name: 'origin', fetchUrl: 'https://github.com/Acme/App.git' }],
    readPrefix: async () => '',
    sourceDirectory: async (directory) => directory,
    isIgnored: async (_root, relative) => ignored(relative),
    readFile: async (_root, relative) => ({ content: Buffer.from(`content of ${relative}`), mode: 0o100600 }),
    isFilesBlocked: () => filesBlocked,
    isBlocked: () => false,
    filesBlockedMessage: 'files are off',
    logger: { warn: () => undefined },
  };
  return { node, calls, sources };
};

describe('satellite bindings on the hub', () => {
  it('map what the machine reports onto each bound project, unknown until it reports', () => {
    const bindings = [{ identity: IDENTITY, cloneUrl: 'git@github.com:acme/app.git', sourceDirectory: '/Users/me/app', files: ['.env'] }, { identity: 'github.com/acme/site', cloneUrl: 'git@github.com:acme/site.git', files: [] }];
    expect(satelliteViewsOf(bindings, [{ identity: IDENTITY, directory: '/p/app', state: 'needs_sign_in', fetchedAt: null, error: 'denied' }])).toEqual([
      { identity: IDENTITY, files: ['.env'], state: 'needs_sign_in', directory: '/p/app', fetchedAt: null, error: 'denied', refusedFiles: [], keptFiles: [] },
      { identity: 'github.com/acme/site', files: [], state: 'unknown', directory: null, fetchedAt: null, error: null, refusedFiles: [], keptFiles: [] },
    ]);
    expect(satelliteViewsOf(bindings, null).map((view) => view.state)).toEqual(['unknown', 'unknown']);
  });

  it('never send a password or token from the origin address to a machine', () => {
    expect(cloneUrlOf([{ name: 'origin', fetchUrl: 'https://user:fixture-password@github.com/acme/app.git' }])).toBeNull();
    expect(cloneUrlOf([{ name: 'origin', fetchUrl: 'https://github.com/acme/app.git?token=fixture' }])).toBeNull();
    expect(cloneUrlOf([{ name: 'origin', fetchUrl: 'ssh://git:fixture@example.com:2222/acme/app.git' }])).toBeNull();
    expect(cloneUrlOf([{ name: 'origin', fetchUrl: 'git@github.com:acme/app.git' }])).toMatchObject({ identity: IDENTITY });
    expect(cloneUrlOf([{ name: 'origin', fetchUrl: 'http://github.com/acme/app.git' }])).toMatchObject({ identity: IDENTITY });
    expect(cloneUrlOf([{ name: 'upstream', fetchUrl: 'http://github.com/acme/app.git' }])).toBeNull();
    expect(cloneUrlOf([{ name: 'upstream', fetchUrl: 'git@github.com:a/b.git' }, { name: 'fork', fetchUrl: 'git@github.com:c/d.git' }])).toBeNull();
    expect(cloneUrlOf([])).toBeNull();
  });

  it('bind a project by its origin, tell the machine, and send the picked files once the machine has its folder', async () => {
    const { node, calls, sources } = createSources();
    const bindings = createSatelliteBindings(sources);

    const views = await bindings.bind(NODE.id, { directory: '/Users/me/app', files: ['.env', './.env'] });
    expect(node.satellite).toEqual([{ identity: IDENTITY, cloneUrl: 'https://github.com/Acme/App.git', sourceDirectory: '/Users/me/app', sourcePrefix: '', files: ['.env'] }]);
    expect(views[0]).toMatchObject({ identity: IDENTITY, state: 'ready', directory: '/home/me/projects/app' });
    expect(calls[0]).toMatchObject({ method: 'PUT', path: '/api/openchamber/node/satellite/projects', body: { projects: [{ identity: IDENTITY, cloneUrl: 'https://github.com/Acme/App.git' }] } });

    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({ method: 'POST', path: SEALED_PROJECT_FILES_ROUTE });
    expect(JSON.parse(calls[1].body.sealed)).toEqual({ directory: '/home/me/projects/app', files: [{ path: '.env', content: Buffer.from('content of .env').toString('base64'), mode: 0o600 }] });

    await bindings.reconcile(NODE.id, false, [READY]);
    expect(calls).toHaveLength(2);
  });

  it('refuse files when the policy forbids sending them, and files that git tracks', async () => {
    const blocked = createSources({ filesBlocked: true });
    await expect(createSatelliteBindings(blocked.sources).bind(NODE.id, { directory: '/Users/me/app', files: ['.env'] })).rejects.toMatchObject({ code: 'enterprise_mode', statusCode: 403 });
    expect(blocked.node.satellite).toEqual([]);
    expect(blocked.calls).toEqual([]);

    await createSatelliteBindings(blocked.sources).bind(NODE.id, { directory: '/Users/me/app', files: [] });
    expect(blocked.calls.map((call) => call.method)).toEqual(['PUT']);

    const tracked = createSources({ ignored: (relative) => relative !== 'package.json' });
    await expect(createSatelliteBindings(tracked.sources).bind(NODE.id, { directory: '/Users/me/app', files: ['package.json'] })).rejects.toMatchObject({ code: 'path_not_ignored' });
  });

  it('refuses a file binding to an old machine and never sends later updates without a seal', async () => {
    const { node, calls, sources } = createSources({ reported: [READY] });
    const bindings = createSatelliteBindings(sources);
    const input = { directory: '/Users/me/app', files: ['.env'] };
    let canSeal = false;
    const prepare = sources.prepareMachineFileSeal;
    sources.prepareMachineFileSeal = async () => {
      if (!canSeal) throw machineFilesNeedUpdate(node.name);
      return prepare();
    };
    await expect(bindings.bind(NODE.id, input)).rejects.toMatchObject({ code: 'insecure_route', statusCode: 409 });
    expect(node.satellite).toEqual([]);
    expect(calls).toEqual([]);

    canSeal = true;
    await bindings.bind(NODE.id, input);
    expect(calls.map((call) => call.method)).toEqual(['PUT', 'POST']);
    sources.readFile = async () => ({ content: Buffer.from('updated'), mode: 0o600 });
    canSeal = false;
    await bindings.reconcile(NODE.id, false, [READY]);
    expect(calls.map((call) => call.method)).toEqual(['PUT', 'POST']);
    expect(bindings.views(node, [READY])[0]).toMatchObject({ state: 'files_refused', refusedFiles: [{ path: '.env', code: 'insecure_route' }] });

    canSeal = true;
    await bindings.reconcile(NODE.id, false, [READY]);
    expect(JSON.parse(calls.at(-1).body.sealed).files[0].content).toBe(Buffer.from('updated').toString('base64'));
    expect(bindings.views(node, [READY])[0].state).toBe('ready');
  });

  it('uses the selected checkout and refuses to send a file once Git tracks it', async () => {
    let ignored = true;
    const { node, calls, sources } = createSources({ ignored: () => ignored, reported: [READY] });
    sources.readFile = async (root) => ({ content: Buffer.from(root), mode: 0o600 });
    const bindings = createSatelliteBindings(sources);
    const [view] = await bindings.bind(NODE.id, { directory: '/work/second-checkout', files: ['.env'] });
    expect(view).not.toHaveProperty('cloneUrl');
    expect(JSON.parse(calls[1].body.sealed).files[0].content).toBe(Buffer.from('/work/second-checkout').toString('base64'));
    ignored = false;
    await bindings.reconcile(NODE.id);
    expect(calls).toHaveLength(2);
    expect(bindings.views(node, [READY])[0]).toMatchObject({ state: 'files_refused', refusedFiles: [{ path: '.env' }] });
    expect(bindings.stateOf(NODE.id, IDENTITY)).toBe('files_refused');
    expect(bindings.stateOf(NODE.id, 'github.com/acme/other')).toBeNull();
  });

  it('stays pending until the machine acknowledges every file and shows refused paths', async () => {
    const { node, sources } = createSources({ reported: [READY] });
    let answer;
    const original = sources.callJson;
    sources.callJson = (id, call) => call.method === 'POST' ? new Promise((resolve) => { answer = resolve; }) : original(id, call);
    const bindings = createSatelliteBindings(sources);
    const saving = bindings.bind(NODE.id, { directory: '/work/app', files: ['.env', 'config/.env'] });
    await vi.waitFor(() => expect(answer).toBeDefined());
    expect(bindings.views(node, [READY])[0]?.state).toBe('sending_files');
    answer({ written: ['.env'], kept: [] });
    expect((await saving)[0]).toMatchObject({ state: 'files_refused', refusedFiles: [{ path: 'config/.env' }] });
    expect(bindings.stateOf(NODE.id, IDENTITY)).toBe('files_refused');
  });

  it('preserves the source subfolder when the destination is registered at the root or the same subfolder', async () => {
    const { calls, sources } = createSources();
    sources.readPrefix = async () => 'apps/web';
    const callJson = sources.callJson;
    sources.callJson = async (id, call) => {
      const answer = await callJson(id, call);
      return call.method === 'POST' ? { written: [], kept: JSON.parse(call.body.sealed).files.map((file) => file.path) } : answer;
    };
    const bindings = createSatelliteBindings(sources);
    expect((await bindings.bind(NODE.id, { directory: '/work/repo/apps/web', files: ['.env'] }))[0]).toMatchObject({ state: 'ready', keptFiles: ['.env'], refusedFiles: [] });
    expect(JSON.parse(calls.at(-1).body.sealed).files[0].path).toBe('apps/web/.env');
    await bindings.reconcile(NODE.id, false, [{ ...READY, directory: '/home/me/projects/app/apps/web', prefix: 'apps/web' }]);
    expect(JSON.parse(calls.at(-1).body.sealed).files[0].path).toBe('.env');
    await bindings.reconcile(NODE.id, false, [{ ...READY, directory: '/home/me/projects/app/apps/api', prefix: 'apps/api' }]);
    expect(calls).toHaveLength(3);
  });

  it('drains the newest status received while a bind is waiting for its response', async () => {
    const { calls, sources } = createSources();
    let answer;
    const original = sources.callJson;
    sources.callJson = (id, call) => call.method === 'PUT' ? new Promise((resolve) => { answer = resolve; }) : original(id, call);
    const bindings = createSatelliteBindings(sources);
    const saving = bindings.bind(NODE.id, { directory: '/work/app', files: ['.env'] });
    await vi.waitFor(() => expect(answer).toBeDefined());
    void bindings.reconcile(NODE.id, false, [{ ...READY, directory: '/work/stale' }]);
    void bindings.reconcile(NODE.id, false, [READY]);
    answer({ satellite: [{ ...READY, state: 'cloning', directory: null }] });
    expect((await saving)[0]?.state).toBe('ready');
    expect(calls).toHaveLength(1);
    expect(JSON.parse(calls[0].body.sealed).directory).toBe(READY.directory);
  });

  it('persists offline removals, retries the full list after restart and clears only acknowledged removals', async () => {
    const { node, sources, calls } = createSources();
    let online = true;
    const callJson = sources.callJson;
    sources.callJson = async (id, call) => {
      if (!online) throw new Error('offline');
      return callJson(id, call);
    };
    const bindings = createSatelliteBindings(sources);
    await bindings.bind(NODE.id, { directory: '/work/app', files: [] });
    online = false;
    expect((await bindings.unbind(NODE.id, IDENTITY))[0]?.state).toBe('removing');
    expect(node.satellite).toMatchObject([{ identity: IDENTITY, removing: true }]);
    online = true;
    const restarted = createSatelliteBindings(sources);
    await restarted.reconcile(NODE.id, true);
    expect(calls.at(-1)?.body).toEqual({ projects: [] });
    expect(node.satellite).toEqual([]);
  });
});
