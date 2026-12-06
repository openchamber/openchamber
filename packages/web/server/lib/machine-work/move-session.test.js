import { execFileSync } from 'node:child_process';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { Readable } from 'node:stream';

import { afterEach, describe, expect, it } from 'vitest';

import { NodeError } from '../nodes/errors.js';
import { createSessionMover } from './move-session.js';

const NODE = 'a1b2c3d4e5f6';
const roots = [];
const tempDir = async () => {
  const root = await fs.realpath(await fs.mkdtemp(path.join(os.tmpdir(), 'oc-move-')));
  roots.push(root);
  return root;
};
const git = (cwd, args) => execFileSync('git', args, { cwd, encoding: 'utf8', env: { ...process.env, GIT_TERMINAL_PROMPT: '0', GIT_CONFIG_GLOBAL: '/dev/null', GIT_AUTHOR_NAME: 't', GIT_AUTHOR_EMAIL: 't@example.invalid', GIT_COMMITTER_NAME: 't', GIT_COMMITTER_EMAIL: 't@example.invalid' } });

afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

const pushedCheckout = async () => {
  const origin = await tempDir();
  git(origin, ['init', '-q', '--bare', '-b', 'main']);
  const checkout = await tempDir();
  git(checkout, ['init', '-q', '-b', 'main']);
  await fs.writeFile(path.join(checkout, 'a.txt'), 'a\n');
  git(checkout, ['add', '.']);
  git(checkout, ['commit', '-qm', 'a']);
  git(checkout, ['remote', 'add', 'origin', origin]);
  git(checkout, ['push', '-q', '-u', 'origin', 'main']);
  // The commit is on the remote now; a hosted URL gives the repository its identity.
  git(checkout, ['remote', 'set-url', 'origin', 'https://github.com/team/app.git']);
  return checkout;
};

const answer = (status, body) => ({ status, headers: {}, body: Readable.from([Buffer.from(JSON.stringify(body))]) });

const createMover = (checkout, metadata, { secureRoute = true } = {}) => {
  const writes = [];
  const marked = new Map();
  const requests = [];
  const mover = createSessionMover({
    requestNode: async (_nodeId, request, options) => {
      if (options?.requireSecureRoute && !secureRoute) throw new NodeError('insecure_route', 'Plain HTTP');
      requests.push({ path: request.path, body: request.body ? JSON.parse(request.body.toString('utf8')) : null });
      if (request.path === '/api/openchamber/node/projects') return answer(200, { projects: [] });
      if (request.path === '/api/openchamber/node/checkout/prepare') return answer(200, { directory: '/home/me/app' });
      if (request.path === '/api/experimental/session/import') return answer(200, { ok: true });
      return answer(404, { error: 'unexpected' });
    },
    exportSession: async () => ({ data: { info: { id: 'ses_here', title: 'Fix', location: { directory: checkout }, metadata }, messages: [] } }),
    sessionBusy: () => false,
    writeMetadata: async (sessionId, patch) => { writes.push([sessionId, patch]); },
    movedSessions: {
      mark: async (sessionId, movedTo) => { marked.set(sessionId, movedTo); },
      get: (sessionId) => marked.get(sessionId) ?? null,
      startMove: () => true,
      endMove: () => {},
    },
    hub: async () => ({ serverId: null, label: 'laptop' }),
    now: () => 1_000,
  });
  return { mover, writes, marked, requests };
};

const move = (mover, routeIsSecure = true) => mover.move(NODE, 'ses_here', { machine: 'island', projectDirectory: '/home/me/app', push: false, routeIsSecure });

const moveWith = async (metadata) => {
  const { mover, writes, marked } = createMover(await pushedCheckout(), metadata);
  const result = await move(mover);
  return { result, writes, marked };
};

describe('the session left behind by a move', () => {
  it('leaves In work, since the work continues in the copy', async () => {
    const { result, writes, marked } = await moveWith({ openchamber: { work: { state: 'open', openedAt: 5, openedBy: 'user' } } });
    expect(marked.get('ses_here')).toMatchObject({ machine: 'island', sessionId: result.sessionId });
    expect(writes).toEqual([['ses_here', { openchamber: { movedTo: { ...marked.get('ses_here'), sourceSessionId: 'ses_here' }, work: { state: 'done', doneAt: 1_000 } } }]]);
  });

  it('gets only the pointer when it was not in work', async () => {
    const { writes, marked } = await moveWith({ openchamber: { work: { state: 'done', doneAt: 3 } } });
    expect(writes).toEqual([['ses_here', { openchamber: { movedTo: { ...marked.get('ses_here'), sourceSessionId: 'ses_here' } } }]]);
  });
});

describe('new files of a moving session', () => {
  const withNewFile = async () => {
    const checkout = await pushedCheckout();
    await fs.writeFile(path.join(checkout, '.env'), 'TOKEN=secret\n');
    return checkout;
  };

  it('are named in the plan, by path only, with whether the route keeps them private', async () => {
    const { mover } = createMover(await withNewFile(), undefined);
    const plan = await mover.plan(NODE, 'ses_here', false);
    expect(plan).toMatchObject({ newFiles: ['.env'], routeIsSecure: false, uncommitted: true });
    expect(JSON.stringify(plan)).not.toContain('secret');
  });

  it('stop the move before anything leaves when the machine is reached over plain http', async () => {
    const { mover, requests, writes, marked } = createMover(await withNewFile(), undefined);
    await expect(move(mover, false)).rejects.toMatchObject({ code: 'insecure_route', message: expect.stringContaining('HTTPS, SSH or the relay') });
    expect(requests).toEqual([]);
    expect(writes).toEqual([]);
    expect(marked.size).toBe(0);
  });

  it('travel with the move over a route that keeps them private', async () => {
    const { mover, requests } = createMover(await withNewFile(), undefined);
    await move(mover, true);
    const prepare = requests.find((request) => request.path === '/api/openchamber/node/checkout/prepare');
    expect(prepare?.body.untracked).toEqual([expect.objectContaining({ path: '.env', content: Buffer.from('TOKEN=secret\n').toString('base64') })]);
  });

  it('leaves the session in place when the new files would travel on a route that changed to plain HTTP', async () => {
    const { mover, requests, writes, marked } = createMover(await withNewFile(), undefined, { secureRoute: false });
    await expect(move(mover, true)).rejects.toMatchObject({ code: 'insecure_route' });
    expect(requests).toEqual([]);
    expect(writes).toEqual([]);
    expect(marked.size).toBe(0);
  });

  it('do not stop a move without new files over plain http', async () => {
    const { mover, marked } = createMover(await pushedCheckout(), undefined);
    await move(mover, false);
    expect(marked.has('ses_here')).toBe(true);
  });
});
