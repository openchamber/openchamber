import { afterEach, describe, expect, it, vi } from 'vitest';

import { createArchivedSessionShellStop } from './archived-session-shells.js';
import { createOpenCodeClient } from './opencode-client.js';

const BASE = 'http://opencode.test';

const shellJob = (id, sessionID, command = `serve ${id}`) => ({ kind: 'shell', id, shellID: id, sessionID, status: 'running', command, time: { started: 1 } });

const fakeOpenCode = ({ jobs, sessions = {}, failCancel = [], failNote = [], jobListStatus = 200 }) => {
  const calls = [];
  const stopped = new Set();
  const json = (data, status = 200) => new Response(JSON.stringify(status === 200 ? { data } : { _tag: 'Failure' }), { status, headers: { 'content-type': 'application/json' } });
  vi.stubGlobal('fetch', vi.fn(async (input, init = {}) => {
    const request = input instanceof Request ? input : null;
    const url = new URL(request ? request.url : String(input));
    const method = request ? request.method : (init.method ?? 'GET');
    const rawBody = request ? await request.text() : init.body;
    const body = rawBody ? JSON.parse(rawBody) : null;
    const directory = (request ? request.headers : new Headers(init.headers)).get('x-opencode-directory');
    calls.push({ method, path: url.pathname, quiet: url.searchParams.get('quiet'), body, directory: directory ? decodeURIComponent(directory) : null });
    if (/^\/api\/shell\/[^/]+$/.test(url.pathname) && method === 'DELETE') return new Response(null, { status: 204 });
    if (url.pathname === '/api/experimental/job' && method === 'GET') return json(jobs.filter((job) => !stopped.has(job.id)), jobListStatus);
    const cancel = /^\/api\/experimental\/job\/([^/]+)\/cancel$/.exec(url.pathname);
    if (cancel && failCancel.includes(cancel[1])) return json(null, 500);
    if (cancel) {
      stopped.add(cancel[1]);
      return new Response(null, { status: 204 });
    }
    const synthetic = /^\/api\/session\/([^/]+)\/synthetic$/.exec(url.pathname);
    if (synthetic) return failNote.includes(synthetic[1]) ? json(null, 500) : json({ id: `msg_${synthetic[1]}` });
    const session = /^\/api\/session\/([^/]+)$/.exec(url.pathname);
    if (session) {
      const record = sessions[decodeURIComponent(session[1])];
      return record === undefined ? json(null, 500) : json({ id: decodeURIComponent(session[1]), ...record });
    }
    return json(null, 404);
  }));
  return {
    cancelled: () => calls.filter((call) => call.path.endsWith('/cancel')).map((call) => call.path.split('/')[4]),
    notes: () => calls.filter((call) => call.path.endsWith('/synthetic')).map((call) => ({ sessionID: call.path.split('/')[3], ...call.body })),
    order: () => calls.filter((call) => call.method !== 'GET').map((call) => call.path),
    calls,
  };
};

const createStop = () => createArchivedSessionShellStop((directory) => createOpenCodeClient({ baseUrl: BASE, directory }));

const ARCHIVED = { location: { directory: '/repo/root' }, time: { created: 1, updated: 2, archived: 2 } };

const tree = {
  ses_root: ARCHIVED,
  ses_child: { parentID: 'ses_root' },
  ses_grandchild: { metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_child' } } },
  ses_other: {},
};

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('archived session shells', () => {
  it('stops the background commands of the archived session and its descendants, and no one else\'s', async () => {
    const openCode = fakeOpenCode({
      jobs: [
        shellJob('sh_root', 'ses_root', 'bun run dev'),
        shellJob('sh_child', 'ses_child'),
        shellJob('sh_grandchild', 'ses_grandchild'),
        shellJob('sh_other', 'ses_other'),
        { kind: 'image', id: 'img_root', sessionID: 'ses_root', status: 'running', time: { started: Date.now() } },
      ],
      sessions: tree,
    });

    await createStop().stop('ses_root');

    expect(openCode.cancelled().sort()).toEqual(['sh_child', 'sh_grandchild', 'sh_root']);
    expect(openCode.calls.filter((call) => call.path.endsWith('/cancel')).map((call) => call.quiet)).toEqual(['true', 'true', 'true']);
    expect(openCode.notes().map((note) => [note.sessionID, note.metadata.openchamberShellCancellation.shellIDs, note.resume]).sort())
      .toEqual([['ses_child', ['sh_child'], false], ['ses_grandchild', ['sh_grandchild'], false], ['ses_root', ['sh_root'], false]]);
    expect(openCode.notes().find((note) => note.sessionID === 'ses_root').text).toContain('`bun run dev`');
    const order = openCode.order();
    expect(order.indexOf('/api/session/ses_root/synthetic')).toBeLessThan(order.indexOf('/api/experimental/job/sh_root/cancel'));
  });

  it('stops nothing when the session was restored before the stop runs', async () => {
    const openCode = fakeOpenCode({ jobs: [shellJob('sh_root', 'ses_root')], sessions: { ...tree, ses_root: { time: { created: 1, updated: 3 } } } });

    await createStop().stop('ses_root');

    expect(openCode.order()).toEqual([]);
  });

  it('keeps stopping the rest when one stop fails, and never rejects', async () => {
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = fakeOpenCode({
      jobs: [shellJob('sh_root', 'ses_root'), shellJob('sh_root_2', 'ses_root'), shellJob('sh_child', 'ses_child'), shellJob('sh_grandchild', 'ses_grandchild')],
      sessions: tree,
      failCancel: ['sh_root'],
      failNote: ['ses_child'],
    });

    await expect(createStop().stop('ses_root')).resolves.toBeUndefined();

    expect(openCode.cancelled().sort()).toEqual(['sh_grandchild', 'sh_root', 'sh_root_2']);
    expect(warn).toHaveBeenCalled();
  });

  it('removes the command in its session\'s folder when OpenCode cannot cancel the job', async () => {
    const openCode = fakeOpenCode({ jobs: [shellJob('sh_root', 'ses_root')], sessions: tree, failCancel: ['sh_root'] });

    await createStop().stop('ses_root');

    expect(openCode.calls.filter((call) => call.method === 'DELETE').map((call) => [call.path, call.directory])).toEqual([['/api/shell/sh_root', '/repo/root']]);
    const [note] = openCode.notes();
    expect(note.text).toContain('Older servers may report cancellation or Shell.NotFoundError');
    expect(note.text).toContain('Do not start it again');
  });

  it('stops nothing when the running commands cannot be listed', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = fakeOpenCode({ jobs: [], sessions: tree, jobListStatus: 500 });

    await expect(createStop().stop('ses_root')).resolves.toBeUndefined();

    expect(openCode.order()).toEqual([]);
  });

  it('leaves a command running when its session cannot be traced to the archived one', async () => {
    vi.spyOn(console, 'warn').mockImplementation(() => {});
    const openCode = fakeOpenCode({ jobs: [shellJob('sh_root', 'ses_root'), shellJob('sh_lost', 'ses_lost')], sessions: tree });

    await createStop().stop('ses_root');

    expect(openCode.cancelled()).toEqual(['sh_root']);
  });

  it('stops a command once when its session and an ancestor are archived together', async () => {
    const openCode = fakeOpenCode({ jobs: [shellJob('sh_child', 'ses_child')], sessions: { ...tree, ses_child: { parentID: 'ses_root', ...ARCHIVED } } });
    const stop = createStop();

    await Promise.all([stop.stop('ses_root'), stop.stop('ses_child')]);

    expect(openCode.cancelled()).toEqual(['sh_child']);
    expect(openCode.notes()).toHaveLength(1);
  });
});
