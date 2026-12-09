import { afterEach, describe, expect, it, vi } from 'vitest';

import type { RuntimeFetchOptions } from '@openchamber/ui/lib/runtime-fetch';
import { linearLikeTrackerDescriptor } from '@openchamber/ui/lib/trackers/descriptor.fixture';
import { guestTrackerResultSchema } from '@openchamber/sdk/schemas';
import { BUILT_IN_LINEAR_TRACKER, createWebTrackerAPI } from './trackers';

const fetchMock = vi.fn(async (_input: string, _init?: RuntimeFetchOptions): Promise<Response> => Response.json({}));

afterEach(() => {
  fetchMock.mockReset();
});

const lastPath = (): string | undefined => fetchMock.mock.calls.at(-1)?.[0];
/** The last request's body as sent. */
const lastBody = (): string => String(fetchMock.mock.calls.at(-1)?.[1]?.body);

const neutralItem = {
  provider: 'linear',
  id: 'uuid-12',
  identifier: 'ENG-12',
  title: 'Broken login',
  url: 'https://linear.app/openchamber/issue/ENG-12',
  state: { id: 's-started', name: 'In Progress', category: 'in-progress' },
  priority: 'urgent',
  assignee: { name: 'Ada', avatarUrl: null },
  container: { id: 'team-eng', key: 'ENG', name: 'Engineering' },
  labels: [{ id: 'l1', name: 'Bug', color: 'EB5757' }],
  fields: [{ id: 'f1', label: 'Story points', value: '5' }],
  parent: null,
  progress: { total: 2, done: 1, more: false },
  updatedAt: '2026-09-30T10:00:00.000Z',
};

/** A server that serves `/api/tracker`; `answer` answers everything after the providers read. */
const trackerServer = (answer: (path: string) => Response) => {
  fetchMock.mockImplementation(async (path: string) => (
    path === '/api/tracker/providers?patterns=full' ? Response.json({ providers: [BUILT_IN_LINEAR_TRACKER] }) : answer(path)
  ));
};

describe('web trackers: an extension tracker\'s status', () => {
  it('keeps the written-off accounts a disconnected status lists, and the connect block beside them', async () => {
    trackerServer(() => Response.json({
      connected: false,
      accounts: [{ id: 'u-1', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: false, authorizedAt: 5, status: 'invalid', invalidReason: 'unauthorized', method: 'token' }],
      connect: { instance: 'https://yt.example.com', instances: { kind: 'user', label: 'Server address' }, hasClient: false, redirectUri: null },
    }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.authStatus('ext-youtrack')).resolves.toEqual({
      connected: false,
      accounts: [{ id: 'u-1', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: false, authorizedAt: 5, status: 'invalid', invalidReason: 'unauthorized', method: 'token' }],
      connect: { instance: 'https://yt.example.com', instances: { kind: 'user', label: 'Server address' }, hasClient: false, redirectUri: null },
    });
    // A malformed account in the list is left out; the status still reads.
    trackerServer(() => Response.json({ connected: false, accounts: [{ id: 42 }], connect: { instance: null, instances: { kind: 'fixed', origin: 'https://yt.example.com' }, hasClient: true, redirectUri: null } }));
    await expect(api.authStatus('ext-youtrack')).resolves.toMatchObject({ connected: false, accounts: [], connect: { hasClient: true } });
  });

  it('keeps the reason a provider gives for an account that needs attention', async () => {
    const account = { id: 'u-1', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: true, authorizedAt: 5, status: 'valid', method: 'token', health: { state: 'needs-attention', reason: 'The token was revoked', checkedAt: 9 } };
    trackerServer(() => Response.json({ connected: true, account, accounts: [account], connect: { instance: 'https://yt.example.com', instances: { kind: 'user', label: 'Server address' }, hasClient: false, redirectUri: null } }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.authStatus('ext-youtrack')).resolves.toMatchObject({ connected: true, account: { health: { state: 'needs-attention', reason: 'The token was revoked', checkedAt: 9 } } });
  });

  it('keeps the stored login a basic-auth reconnect fills in', async () => {
    const account = { id: 'u-1', login: 'mona@corp', name: 'Mona', user: { name: 'Mona', avatarUrl: null }, current: true, method: 'token' };
    trackerServer(() => Response.json({ connected: true, account, accounts: [account] }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.authStatus('ext-youtrack')).resolves.toMatchObject({ account: { login: 'mona@corp' }, accounts: [{ login: 'mona@corp' }] });
  });

  it('reads the server of each account and the servers with a saved OAuth client', async () => {
    trackerServer(() => Response.json({
      connected: true,
      account: { id: 'u-2', name: 'Bob', instance: 'https://b.example.com', current: true },
      accounts: [
        { id: 'u-1', name: 'Mona', instance: 'https://a.example.com', current: false },
        { id: 'u-2', name: 'Bob', instance: 'https://b.example.com', current: true },
      ],
      connect: { instance: 'https://b.example.com', instances: { kind: 'user', label: 'Server address' }, hasClient: true, redirectUri: null },
    }));
    const status = await createWebTrackerAPI({ fetch: fetchMock }).authStatus('ext-youtrack');
    expect(status.accounts?.map((account) => `${account.id}@${account.instance}`)).toEqual(['u-1@https://a.example.com', 'u-2@https://b.example.com']);
    expect(status.connect).toMatchObject({ instance: 'https://b.example.com', hasClient: true });
  });
});

describe('web trackers: providers', () => {
  it('reads the trackers the server serves', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ providers: [{ ...BUILT_IN_LINEAR_TRACKER, name: 'Linear EU' }] }));
    const providers = await createWebTrackerAPI({ fetch: fetchMock }).providers();
    expect(providers.map((provider) => [provider.id, provider.name])).toEqual([['linear', 'Linear EU']]);
    expect(lastPath()).toBe('/api/tracker/providers?patterns=full');
  });

  it('answers with the built-in Linear descriptor when the server predates the route', async () => {
    fetchMock.mockResolvedValueOnce(new Response('Not Found', { status: 404 }));
    await expect(createWebTrackerAPI({ fetch: fetchMock }).providers()).resolves.toEqual([BUILT_IN_LINEAR_TRACKER]);
  });

  // The fixture is checked against the server's own descriptor in `server/lib/linear/tracker.test.js`.
  it('keeps the built-in descriptor identical to the server\'s', () => {
    expect(BUILT_IN_LINEAR_TRACKER).toEqual(linearLikeTrackerDescriptor());
  });

  it('keeps the built-in descriptor valid against the UI schema', async () => {
    fetchMock.mockResolvedValueOnce(Response.json({ providers: [BUILT_IN_LINEAR_TRACKER] }));
    await expect(createWebTrackerAPI({ fetch: fetchMock }).providers()).resolves.toEqual([BUILT_IN_LINEAR_TRACKER]);
  });

  it('fails instead of answering an empty list when the read fails or is unreadable', async () => {
    const api = createWebTrackerAPI({ fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'Trackers unavailable' }, { status: 503 }));
    await expect(api.providers()).rejects.toThrow('Trackers unavailable');
    fetchMock.mockResolvedValueOnce(Response.json({ providers: [{ id: 'linear', name: 'Linear' }] }));
    await expect(api.providers()).rejects.toThrow('no readable tracker');
    fetchMock.mockResolvedValueOnce(Response.json({ providers: [] }));
    await expect(api.providers()).resolves.toEqual([]);
  });

  it('reads a 2xx answer that is not JSON as a server that predates the route', async () => {
    const api = createWebTrackerAPI({ fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(new Response('<!doctype html><title>app</title>', { status: 200, headers: { 'content-type': 'text/html; charset=utf-8' } }));
    await expect(api.providers()).resolves.toEqual([BUILT_IN_LINEAR_TRACKER]);
    fetchMock.mockResolvedValueOnce(Response.json({ connected: false }));
    await api.authStatus('linear');
    expect(lastPath()).toBe('/api/linear/auth/status');
  });

  it('still fails on a refused, failing or malformed JSON answer', async () => {
    const api = createWebTrackerAPI({ fetch: fetchMock });
    fetchMock.mockResolvedValueOnce(Response.json({ error: 'Unauthorized' }, { status: 401 }));
    await expect(api.providers()).rejects.toThrow('Unauthorized');
    fetchMock.mockResolvedValueOnce(new Response('oops', { status: 500, headers: { 'content-type': 'text/html' } }));
    await expect(api.providers()).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(new Response('{"providers": [', { status: 200, headers: { 'content-type': 'application/json' } }));
    await expect(api.providers()).rejects.toThrow();
    fetchMock.mockResolvedValueOnce(Response.json({ trackers: [] }));
    await expect(api.providers()).rejects.toThrow();
  });

  it('asks the new runtime which wire it speaks after a switch', async () => {
    let runtime = 'url:https://new.example';
    const api = createWebTrackerAPI({ fetch: fetchMock, runtimeKey: () => runtime });
    fetchMock.mockResolvedValueOnce(Response.json({ providers: [BUILT_IN_LINEAR_TRACKER] }));
    await api.providers();

    // The older server has no `/api/tracker`; its first call asks before it reads.
    runtime = 'url:https://old.example';
    fetchMock.mockImplementation(async (path: string) => (
      path === '/api/tracker/providers?patterns=full' ? new Response('Not Found', { status: 404 }) : Response.json({ connected: false })
    ));
    await api.authStatus('linear');
    expect(fetchMock.mock.calls.slice(-2).map(([path]) => path)).toEqual(['/api/tracker/providers?patterns=full', '/api/linear/auth/status']);
  });
});

describe('web trackers: the neutral routes', () => {
  it('names the tracker in every path and sends the list filters as asked', async () => {
    trackerServer(() => Response.json({ connected: true, items: [neutralItem, { id: 'broken' }], cursor: 'c2', hasMore: true }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    const result = await api.list('linear', { query: ' login ', state: 'in-progress', people: 'me', priority: 'high', containerId: 'team-eng', savedFilter: 'f-1', account: 'acct-1' });
    expect(lastPath()).toBe('/api/tracker/linear/items/list?query=login&state=in-progress&people=me&priority=high&containerId=team-eng&savedFilter=f-1&account=acct-1');
    // One malformed item is dropped, never the list; label colours read as `#rrggbb`.
    expect(result).toEqual({
      connected: true,
      items: [{ ...neutralItem, labels: [{ id: 'l1', name: 'Bug', color: '#eb5757' }] }],
      cursor: 'c2',
      hasMore: true,
    });
  });

  it('keeps a saved filter id opaque from the provider answer to the next request', async () => {
    trackerServer((path) => Response.json(path.includes('/filters')
      ? { connected: true, filters: [{ id: '  f-1  ', name: 'My queue' }] }
      : { connected: true, items: [], cursor: null, hasMore: false }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.savedFilters('linear', 'acct-1')).resolves.toEqual({ connected: true, filters: [{ id: '  f-1  ', name: 'My queue' }] });
    expect(lastPath()).toBe('/api/tracker/linear/filters?account=acct-1');
    await api.list('linear', { savedFilter: '  f-1  ', account: 'acct-1' });
    expect(lastPath()).toBe('/api/tracker/linear/items/list?savedFilter=++f-1++&account=acct-1');
  });

  it('reads an item with its comments and children', async () => {
    trackerServer(() => Response.json({
      connected: true,
      item: {
        ...neutralItem,
        description: 'Users cannot sign in.',
        comments: [{ id: 'c1', body: 'Still broken', createdAt: null, author: { name: 'Bob', avatarUrl: null } }],
        children: [{ ...neutralItem, id: 'uuid-13', identifier: 'ENG-13', labels: undefined, progress: undefined, parent: undefined }],
        childrenMore: true,
      },
    }));
    const result = await createWebTrackerAPI({ fetch: fetchMock }).get('linear', 'uuid-12');
    expect(lastPath()).toBe('/api/tracker/linear/items/get?id=uuid-12');
    if (!result.connected || !result.item) throw new Error('expected an item');
    expect(result.item.comments).toEqual([{ id: 'c1', body: 'Still broken', createdAt: null, author: { name: 'Bob', avatarUrl: null } }]);
    expect(result.item.children?.map((child) => child.identifier)).toEqual(['ENG-13']);
    // A related item keeps the rows the provider sent for it.
    expect(result.item.children?.[0]?.fields).toEqual([{ id: 'f1', label: 'Story points', value: '5' }]);
    expect(result.item.childrenMore).toBe(true);
  });

  it('keeps an empty title and empty field rows on the item and its related items through the guest result', async () => {
    const blank = { ...neutralItem, title: '', fields: [{ id: 'f-empty', label: 'Due date', value: '' }] };
    const child = { ...blank, id: 'uuid-13', identifier: 'ENG-13' };
    trackerServer((path) => Response.json(path.includes('/items/get')
      ? { connected: true, item: { ...blank, parent: { ...neutralItem, fields: [{ id: 'f-parent', label: 'Parent row', value: '' }] }, children: [child] } }
      : { connected: true, items: [blank], cursor: null, hasMore: false }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    const listed = await api.list('jira', {});
    expect(listed).toMatchObject({ connected: true, items: [{ title: '', fields: blank.fields }] });
    expect(guestTrackerResultSchema.safeParse({ op: 'list', result: listed }).success).toBe(true);
    const detail = await api.get('jira', 'uuid-12');
    if (!detail.connected || !detail.item) throw new Error('expected an item');
    expect(detail.item.title).toBe('');
    expect(detail.item.fields).toEqual(blank.fields);
    expect(detail.item.parent?.fields).toEqual([{ id: 'f-parent', label: 'Parent row', value: '' }]);
    expect(detail.item.children?.[0]?.fields).toEqual(blank.fields);
    expect(guestTrackerResultSchema.safeParse({ op: 'get', result: detail }).success).toBe(true);
  });

  it('passes a disconnected answer through and rejects a failed one', async () => {
    trackerServer(() => Response.json({ connected: false }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.states('linear', 'team-eng')).resolves.toEqual({ connected: false });
    expect(lastPath()).toBe('/api/tracker/linear/states?containerId=team-eng');
    await expect(api.savedFilters('linear')).resolves.toEqual({ connected: false });
    expect(lastPath()).toBe('/api/tracker/linear/filters');

    fetchMock.mockResolvedValueOnce(Response.json({ error: 'This tracker does not support this action', code: 'UNSUPPORTED' }, { status: 404 }));
    await expect(api.mappingGet('linear')).rejects.toThrow('does not support');
  });

  it('posts an item comment with its identifier and keeps the optional answer', async () => {
    trackerServer(() => Response.json({ connected: true, comment: { id: 'c-1' } }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.commentCreate('linear', { identifier: 'ENG-12', body: 'Fixed' })).resolves.toEqual({ connected: true, comment: { id: 'c-1' } });
    expect(lastPath()).toBe('/api/tracker/linear/comments');
    expect(lastBody()).toBe(JSON.stringify({ identifier: 'ENG-12', body: 'Fixed', account: null }));
    await expect(api.commentCreate('linear', { identifier: 'ENG-12', body: 'Fixed', account: 'u-1' })).resolves.toEqual({ connected: true, comment: { id: 'c-1' } });
    expect(lastBody()).toBe(JSON.stringify({ identifier: 'ENG-12', body: 'Fixed', account: 'u-1' }));
    await api.commentCreate('linear', { identifier: 'ENG-12', body: 'Fixed', account: 'u-1', instance: 'https://b.example.com' });
    expect(lastBody()).toBe(JSON.stringify({ identifier: 'ENG-12', body: 'Fixed', account: 'u-1', instance: 'https://b.example.com' }));
    trackerServer(() => Response.json({ connected: true, comment: null }));
    await expect(api.commentCreate('linear', { identifier: 'ENG-404', body: 'Fixed' })).resolves.toEqual({ connected: true, comment: null });
    trackerServer(() => Response.json({ connected: false }));
    await expect(api.commentCreate('linear', { identifier: 'ENG-12', body: 'Fixed' })).resolves.toEqual({ connected: false });
  });

  it('fails the saved-filter read when the provider answer is partial or malformed', async () => {
    const api = createWebTrackerAPI({ fetch: fetchMock });
    trackerServer(() => Response.json({ connected: true, filters: [{ id: 'f-1', name: 'My queue' }] }));
    await expect(api.savedFilters('linear')).resolves.toEqual({ connected: true, filters: [{ id: 'f-1', name: 'My queue' }] });

    const spaced = ' '.repeat(256);
    trackerServer(() => Response.json({ connected: true, filters: [{ id: 'f-2', name: spaced }] }));
    await expect(api.savedFilters('linear')).resolves.toEqual({ connected: true, filters: [{ id: 'f-2', name: spaced }] });

    for (const answer of [
      { connected: true, filters: [{ id: 'f-1', name: 'My queue' }, { id: 'f-2' }] },
      { connected: true, filters: 'not a list' },
      { connected: true, filters: [{ id: 'f-1', name: 'My queue', jql: 'project = X' }] },
      { connected: true, filters: Array.from({ length: 101 }, (_, index) => ({ id: `f-${index}`, name: `Filter ${index}` })) },
    ]) {
      trackerServer(() => Response.json(answer));
      await expect(api.savedFilters('linear')).rejects.toThrow('Failed to load tracker filters: unreadable answer');
    }
    expect(lastPath()).toBe('/api/tracker/linear/filters');
  });

  it('sends writes with their neutral bodies', async () => {
    trackerServer((path) => Response.json(path.endsWith('/preferences') ? { sessionComments: true } : { connected: true, posted: true, commentId: 'c1' }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await api.sessionStatusPost('linear', { kind: 'started', sessionId: 's1', identifier: 'ENG-12' });
    expect(lastPath()).toBe('/api/tracker/linear/session-status');
    expect(lastBody()).toBe(JSON.stringify({ kind: 'started', sessionId: 's1', identifier: 'ENG-12' }));
    await expect(api.preferencesSet('linear', { sessionComments: true })).resolves.toEqual({ sessionComments: true });
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('PUT');
    await api.refreshItemReads('linear', 'ENG-12');
    expect(lastPath()).toBe('/api/tracker/linear/read-cache/refresh?scope=item&identifier=ENG-12');
    expect(fetchMock.mock.calls.at(-1)?.[1]?.method).toBe('POST');
  });

  it('reads a skip for a destination site with no connected account', async () => {
    trackerServer(() => Response.json({ connected: true, posted: false, skipped: 'account-not-connected' }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.sessionStatusPost('ext-jira', { kind: 'completed', sessionId: 's1' }))
      .resolves.toEqual({ connected: true, posted: false, skipped: 'account-not-connected' });
  });
});

describe('web trackers: a server from before /api/tracker', () => {
  const legacyServer = (answer: (path: string) => Response) => {
    fetchMock.mockImplementation(async (path: string) => (
      path.startsWith('/api/tracker') ? new Response('Not Found', { status: 404 }) : answer(path)
    ));
  };

  it('reads Linear through the legacy routes in the neutral shapes', async () => {
    legacyServer((path) => {
      if (path.startsWith('/api/linear/auth/status')) {
        return Response.json({
          connected: true,
          user: { id: 'u', name: 'Ada', displayName: 'ada', email: 'ada@example.com', avatarUrl: null },
          organization: { id: 'org-1', name: 'OpenChamber', urlKey: 'oc' },
          workspaces: [{ id: 'org-1', name: 'OpenChamber', urlKey: 'oc', current: true, user: null, authorizedAt: 5 }],
        });
      }
      return Response.json({
        connected: true,
        issues: [{
          id: 'uuid-12',
          identifier: 'ENG-12',
          title: 'Broken login',
          url: 'https://linear.app/openchamber/issue/ENG-12',
          state: { id: 's-started', name: 'In Progress', type: 'started' },
          assignee: { name: 'Ada', displayName: 'ada', avatarUrl: null },
          team: { id: 'team-eng', key: 'ENG', name: 'Engineering' },
          priority: 1,
          labels: [],
          parent: null,
          subIssueProgress: null,
        }],
        cursor: null,
        hasMore: false,
      });
    });
    const api = createWebTrackerAPI({ fetch: fetchMock });
    await expect(api.providers()).resolves.toEqual([BUILT_IN_LINEAR_TRACKER]);

    await expect(api.authStatus('linear')).resolves.toEqual({
      connected: true,
      account: { id: 'org-1', name: 'OpenChamber', current: true, user: null, authorizedAt: 5 },
      accounts: [{ id: 'org-1', name: 'OpenChamber', current: true, user: null, authorizedAt: 5 }],
    });

    const listed = await api.list('linear', { state: 'in-progress', people: 'me', containerId: 'team-eng' });
    expect(lastPath()).toBe('/api/linear/issues/list?status=started&assignee=me&teamId=team-eng');
    expect(listed).toEqual({
      connected: true,
      items: [{
        provider: 'linear',
        id: 'uuid-12',
        identifier: 'ENG-12',
        title: 'Broken login',
        url: 'https://linear.app/openchamber/issue/ENG-12',
        state: { id: 's-started', name: 'In Progress', category: 'in-progress' },
        priority: 'urgent',
        assignee: { name: 'Ada', avatarUrl: null },
        container: { id: 'team-eng', key: 'ENG', name: 'Engineering' },
        updatedAt: null,
        labels: [],
        parent: null,
        progress: null,
      }],
      cursor: null,
      hasMore: false,
    });
  });

  it('carries a container kind and parent through item list and detail reads', async () => {
    const sprint = { id: 's-1', key: null, name: 'Sprint 1', kind: 'sprint', parent: { id: 'b-1', key: null, name: 'Board' } };
    const item = { ...neutralItem, provider: 'jira', container: sprint };
    trackerServer((path) => Response.json(path.includes('/items/get') ? { connected: true, item } : { connected: true, items: [item], cursor: null, hasMore: false }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    const list = await api.list('jira', {});
    if (!list.connected) throw new Error('expected a list');
    expect(list.items[0]?.container).toEqual(sprint);
    const detail = await api.get('jira', 'uuid-12');
    if (!detail.connected || !detail.item) throw new Error('expected an item');
    expect(detail.item.container).toEqual(sprint);
  });

  it('carries a container kind and parent through the mapping read', async () => {
    trackerServer(() => Response.json({
      connected: true,
      defaultProjectPath: null,
      containers: [
        { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project', projectPath: '/proj' },
        { id: 'b-1', key: null, name: 'Board', kind: 'board', parent: { id: 'p-1', key: 'PROJ', name: 'Project' }, projectPath: null },
      ],
    }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    const mapping = await api.mappingGet('jira');
    expect(lastPath()).toBe('/api/tracker/jira/mapping');
    expect(mapping).toEqual({
      connected: true,
      defaultProjectPath: null,
      containers: [
        { id: 'p-1', key: 'PROJ', name: 'Project', kind: 'project', projectPath: '/proj' },
        { id: 'b-1', key: null, name: 'Board', kind: 'board', parent: { id: 'p-1', key: 'PROJ', name: 'Project' }, projectPath: null },
      ],
    });
  });

  it('writes in Linear field names and refuses any other tracker', async () => {
    legacyServer(() => Response.json({ connected: true, defaultProjectPath: '/repo', teams: [{ id: 'team-eng', key: 'ENG', name: 'Engineering', projectPath: '/eng' }] }));
    const api = createWebTrackerAPI({ fetch: fetchMock });
    const mapping = await api.mappingSet('linear', { defaultProjectPath: '/repo', containerProjectPaths: { 'team-eng': '/eng' } });
    expect(lastPath()).toBe('/api/linear/mapping');
    expect(lastBody()).toBe(JSON.stringify({ defaultProjectPath: '/repo', teamProjectPaths: { 'team-eng': '/eng' } }));
    expect(mapping).toEqual({ connected: true, defaultProjectPath: '/repo', containers: [{ id: 'team-eng', key: 'ENG', name: 'Engineering', projectPath: '/eng' }] });

    await api.authActivate('linear', 'org-2').catch(() => undefined);
    expect(lastBody()).toBe(JSON.stringify({ organizationId: 'org-2' }));
    await expect(api.list('jira')).rejects.toThrow('Unknown tracker');
    await expect(api.commentCreate('linear', { identifier: 'ENG-12', body: 'Fixed' })).rejects.toThrow('not available');
  });
});
