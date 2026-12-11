import { beforeEach, describe, expect, it, vi } from 'vitest';
import {
  issueReference, pullReference, readReferencesAcross, readReferencesAcrossRequest, resetReferencePageCache,
} from './references-across.js';

const ORIGIN = 'https://gitea.example.com';
const REPO = { owner: 'acme', name: 'app', url: `${ORIGIN}/acme/app`, source: 'origin' };

const context = (directory, accountId = 'acct-1') => ({
  directory,
  repositoryId: `repo-${directory}`,
  provider: 'gitea',
  instance: ORIGIN,
  accountId,
  bindingRevision: 1,
  primaryRemote: 'origin',
});

const request = (contexts, extra = {}) => readReferencesAcrossRequest({ contexts, kind: 'issue', ...extra }, 'gitea');

const rawIssue = (number, updated, extra = {}) => ({
  number,
  title: `Issue ${number}`,
  html_url: `${ORIGIN}/acme/app/issues/${number}`,
  state: 'open',
  user: { login: 'alice', avatar_url: `${ORIGIN}/avatars/alice` },
  labels: [{ name: 'bug', color: '#d73a4a' }, { name: 'task' }, { bogus: true }],
  comments: 2,
  body: 'Steps to reproduce',
  created_at: '2026-01-01T00:00:00Z',
  updated_at: updated,
  ...extra,
});

const rawPull = (number, updated, extra = {}) => ({
  number,
  title: `PR ${number}`,
  html_url: `${ORIGIN}/acme/app/pulls/${number}`,
  state: 'open',
  user: { login: 'alice' },
  labels: [],
  comments: 1,
  body: 'A change',
  head: {
    ref: 'feature',
    sha: 'a'.repeat(40),
    repo: {
      name: 'app', owner: { login: 'acme' }, html_url: `${ORIGIN}/acme/app`,
      clone_url: `${ORIGIN}/acme/app.git`, ssh_url: 'git@gitea.example.com:acme/app.git',
    },
  },
  base: { ref: 'main' },
  created_at: '2026-01-01T00:00:00Z',
  updated_at: updated,
  ...extra,
});

/**
 * A resource service whose upstream pages are given per folder and page
 * number. An item is kept unless it is given as `{ raw, keep: false }`.
 */
const serviceWith = (pagesByDirectory, { repo = REPO, order = 'created', needsDetail = false, detail } = {}) => ({
  listReferenceCandidates: vi.fn(async (directory, options) => {
    const pages = pagesByDirectory[directory] ?? {};
    const page = pages[options.page] ?? { items: [], hasMore: false };
    if (page.error) throw page.error;
    return {
      repo,
      entries: page.items.map((item) => ('keep' in item && 'raw' in item ? item : { raw: item, keep: true })),
      hasMore: page.hasMore,
      order,
      needsDetail,
    };
  }),
  readPullDetail: vi.fn(async (_repo, number) => detail(number)),
});

const healthy = async (candidate) => ({ ...candidate, primaryRemote: 'origin' });

/** Upstream pages of 50 from a list already in the host's order. */
const paged = (items, size = 50) => {
  const pages = {};
  for (let index = 0; index * size < items.length; index += 1) {
    pages[index + 1] = { items: items.slice(index * size, (index + 1) * size), hasMore: (index + 1) * size < items.length };
  }
  return pages;
};

const day = (value) => `2026-10-${String(value).padStart(2, '0')}T00:00:00Z`;

/** Read every page of a search, following its cursor. */
const readAll = async (input, options) => {
  const pages = [];
  let cursor = null;
  for (let guard = 0; guard < 50; guard += 1) {
    const page = await readReferencesAcross({ providerId: 'gitea', validateReadContext: healthy, ...options, input: { ...input, cursor } });
    pages.push(page);
    if (!page.hasMore) return pages;
    cursor = page.cursor;
  }
  throw new Error('The search never ended');
};

const keyOf = (item) => `${item.directory}#${item.number}`;

beforeEach(() => {
  resetReferencePageCache();
  vi.restoreAllMocks();
});

describe('readReferencesAcrossRequest', () => {
  it('keeps one context per folder, in the order asked, and remembers every directory', () => {
    const first = context('/a');
    const second = context('/b');
    const input = readReferencesAcrossRequest({
      contexts: [first, { ...first }, second],
      kind: 'pull',
      state: 'closed',
      people: 'created',
      query: ' crash ',
      cursor: null,
    }, 'gitea');

    expect(input.contexts).toEqual([first, second]);
    expect(input.directories).toEqual(['/a', '/a', '/b']);
    expect(input).toMatchObject({ kind: 'pull', state: 'closed', people: 'created', query: ' crash ' });
  });

  it('refuses another provider, an unknown field, a bad kind and more than 100 folders', () => {
    expect(readReferencesAcrossRequest({
      contexts: [{ ...context('/a'), provider: 'forgejo' }], kind: 'issue',
    }, 'gitea')).toBeNull();
    expect(readReferencesAcrossRequest({ contexts: [context('/a')], kind: 'issue', extra: true }, 'gitea')).toBeNull();
    expect(readReferencesAcrossRequest({ contexts: [context('/a')], kind: 'commit' }, 'gitea')).toBeNull();
    // The board sends no labels here; a label filter this search cannot apply is refused.
    expect(readReferencesAcrossRequest({ contexts: [context('/a')], kind: 'issue', labels: [] }, 'gitea')).not.toBeNull();
    expect(readReferencesAcrossRequest({ contexts: [context('/a')], kind: 'issue', labels: ['bug'] }, 'gitea')).toBeNull();
    expect(readReferencesAcrossRequest({ contexts: [{ ...context('/a'), bindingRevision: -1 }], kind: 'issue' }, 'gitea')).toBeNull();
    expect(readReferencesAcrossRequest({
      contexts: Array.from({ length: 101 }, (_value, index) => context(`/folder/${index}`)), kind: 'issue',
    }, 'gitea')).toBeNull();
  });
});

describe('Gitea reference mapping', () => {
  it('maps an issue with its author, labels, comments and body preview', () => {
    expect(issueReference(rawIssue(7, '2026-10-01T00:00:00Z'), REPO, '/repo')).toEqual({
      kind: 'issue',
      number: 7,
      title: 'Issue 7',
      url: `${ORIGIN}/acme/app/issues/7`,
      body: 'Steps to reproduce',
      bodyTruncated: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-10-01T00:00:00Z',
      author: { login: 'alice', avatarUrl: `${ORIGIN}/avatars/alice` },
      labels: [{ name: 'bug', color: 'd73a4a' }, { name: 'task' }],
      commentCount: 2,
      sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' },
      // Gitea sends no close reason, so a closed issue reads as done.
      state: 'open',
      directory: '/repo',
    });
    expect(issueReference(rawIssue(8, '2026-10-01T00:00:00Z', { state: 'closed' }), REPO, '/repo'))
      .toMatchObject({ state: 'completed' });
  });

  it('skips a pull request in the issue list, and an unmappable issue', () => {
    expect(issueReference(rawIssue(9, '2026-10-01T00:00:00Z', { pull_request: { merged: false } }), REPO, '/repo')).toBeNull();
    expect(issueReference(rawIssue(10, '2026-10-01T00:00:00Z', { html_url: undefined }), REPO, '/repo')).toBeNull();
    expect(issueReference(rawIssue(11, '2026-10-01T00:00:00Z', { state: 'draft' }), REPO, '/repo')).toBeNull();
  });

  it('cuts a long body at the preview size', () => {
    const mapped = issueReference(rawIssue(12, '2026-10-01T00:00:00Z', { body: 'x'.repeat(20_001) }), REPO, '/repo');
    expect(mapped.body).toHaveLength(20_000);
    expect(mapped.bodyTruncated).toBe(true);
  });

  it('maps a pull request with its branches, head repository and state', () => {
    expect(pullReference(rawPull(3, '2026-10-02T00:00:00Z'), REPO, '/repo')).toEqual({
      kind: 'pull',
      number: 3,
      title: 'PR 3',
      url: `${ORIGIN}/acme/app/pulls/3`,
      body: 'A change',
      bodyTruncated: false,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-10-02T00:00:00Z',
      author: { login: 'alice' },
      labels: [],
      commentCount: 1,
      sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' },
      state: 'open',
      draft: false,
      head: 'feature',
      base: 'main',
      headSha: 'a'.repeat(40),
      headRepo: {
        owner: 'acme',
        repo: 'app',
        url: `${ORIGIN}/acme/app`,
        cloneUrl: `${ORIGIN}/acme/app.git`,
        sshUrl: 'git@gitea.example.com:acme/app.git',
      },
      directory: '/repo',
    });
    expect(pullReference(rawPull(4, '2026-10-02T00:00:00Z', { merged: true }), REPO, '/repo')).toMatchObject({ state: 'merged' });
    expect(pullReference(rawPull(5, '2026-10-02T00:00:00Z', { draft: true }), REPO, '/repo')).toMatchObject({ draft: true });
    expect(pullReference(rawPull(6, '2026-10-02T00:00:00Z', { title: 'WIP: half done' }), REPO, '/repo')).toMatchObject({ draft: true });
  });

  it('skips a pull request without a head commit or base branch, and one with a gone head repository', () => {
    expect(pullReference(rawPull(7, '2026-10-02T00:00:00Z', { head: { ref: 'feature', repo: null } }), REPO, '/repo')).toBeNull();
    expect(pullReference(rawPull(8, '2026-10-02T00:00:00Z', { base: {} }), REPO, '/repo')).toBeNull();
    expect(pullReference(rawPull(9, '2026-10-02T00:00:00Z', { head: { ref: 'feature', sha: 'b'.repeat(40), repo: null } }), REPO, '/repo'))
      .toMatchObject({ headRepo: null });
  });
});

describe('readReferencesAcross', () => {
  it('merges the folders in the host order and pages through each result once', async () => {
    const service = serviceWith({
      '/a': paged(Array.from({ length: 20 }, (_value, index) => rawIssue(20 - index, day(20 - index), { created_at: day(20 - index) }))),
      '/b': paged(Array.from({ length: 20 }, (_value, index) => rawIssue(120 - index, day(20 - index), { created_at: `2026-09-${String(20 - index).padStart(2, '0')}T00:00:00Z` }))),
    });
    const input = request([context('/a'), context('/b')]);

    const [first, second] = await readAll(input, { resolveService: async () => service });

    expect(first.items).toHaveLength(30);
    expect(first.items[0]).toMatchObject({ number: 20, directory: '/a' });
    expect(first.items.at(-1)).toMatchObject({ number: 111, directory: '/b' });
    expect(first.hasMore).toBe(true);
    expect(first.repositories).toEqual([
      { directory: '/a', status: 'included', repo: { owner: 'acme', repo: 'app', url: `${ORIGIN}/acme/app` } },
      { directory: '/b', status: 'included', repo: { owner: 'acme', repo: 'app', url: `${ORIGIN}/acme/app` } },
    ]);
    expect(second.items.map((item) => item.number)).toEqual([110, 109, 108, 107, 106, 105, 104, 103, 102, 101]);
    expect(second).toMatchObject({ cursor: null, hasMore: false });
    // The page each folder stopped in is cached, so paging reads nothing again.
    expect(service.listReferenceCandidates).toHaveBeenCalledTimes(2);
  });

  it('orders issues by creation, the order Gitea lists them in, past the first upstream page', async () => {
    // An old issue updated a moment ago sits on the second upstream page of
    // /a, where its creation puts it; sorting by update would have to read it
    // before it could rank it first.
    const a = Array.from({ length: 80 }, (_value, index) => rawIssue(80 - index, '2026-10-01T00:00:00Z', {
      created_at: new Date(Date.UTC(2026, 8, 1) - index * 3_600_000).toISOString(),
      updated_at: index === 70 ? '2026-12-01T00:00:00Z' : '2026-10-01T00:00:00Z',
    }));
    // /b repeats /a's numbers and creation times, so the folder breaks the ties.
    const b = a.map((item) => ({ ...item, updated_at: '2026-10-01T00:00:00Z' }));
    const service = serviceWith({ '/a': paged(a), '/b': paged(b) });
    const input = request([context('/b'), context('/a')]);

    const pages = await readAll(input, { resolveService: async () => service });
    const shown = pages.flatMap((page) => page.items);

    const expected = [...a.map((item) => ({ ...item, directory: '/a' })), ...b.map((item) => ({ ...item, directory: '/b' }))]
      .sort((left, right) => Date.parse(right.created_at) - Date.parse(left.created_at)
        || right.number - left.number
        || (left.directory < right.directory ? -1 : 1))
      .map((item) => `${item.directory}#${item.number}`);
    expect(shown.map(keyOf)).toEqual(expected);
    expect(new Set(shown.map(keyOf)).size).toBe(160);
    expect(shown.findIndex((item) => item.directory === '/a' && item.number === 10)).toBe(expected.indexOf('/a#10'));
  });

  it('orders the unfiltered pull list by last update, the order it is read in', async () => {
    const items = (base) => Array.from({ length: 60 }, (_value, index) => rawPull(base + 60 - index, '2026-10-01T00:00:00Z', {
      updated_at: new Date(Date.UTC(2026, 9, 1) - (index * 2 + (base ? 1 : 0)) * 60_000).toISOString(),
    }));
    const service = serviceWith({ '/a': paged(items(0)), '/b': paged(items(100)) }, { order: 'updated' });
    const input = request([context('/a'), context('/b')], { kind: 'pull' });

    const shown = (await readAll(input, { resolveService: async () => service })).flatMap((page) => page.items);

    expect(shown).toHaveLength(120);
    const times = shown.map((item) => Date.parse(item.updatedAt));
    expect(times).toEqual([...times].sort((left, right) => right - left));
  });

  it('reads past an upstream page the filter empties instead of ending the list', async () => {
    // A first page of only unmerged closed pull requests, or review requests
    // in other repositories: nothing on it is kept, the next page has matches.
    const dropped = Array.from({ length: 50 }, (_value, index) => ({ raw: rawIssue(200 - index, day(5), { created_at: day(20) }), keep: false }));
    const matches = [rawIssue(10, day(5), { created_at: day(10) }), rawIssue(9, day(5), { created_at: day(9) })];
    const service = serviceWith({ '/a': { 1: { items: dropped, hasMore: true }, 2: { items: matches, hasMore: false } } });
    const input = request([context('/a')]);

    const pages = await readAll(input, { resolveService: async () => service });

    expect(pages.flatMap((page) => page.items).map((item) => item.number)).toEqual([10, 9]);
    expect(pages.at(-1)).toMatchObject({ hasMore: false, cursor: null });
  });

  it('never shows an entry the filter dropped after a kept one on the same upstream page', async () => {
    // A review-request search returns another repository's pull request 4
    // and an unreadable entry between this repository's 5 and 3.
    const listed = [
      rawIssue(5, day(5), { created_at: day(5), pull_request: {} }),
      { raw: rawIssue(4, day(4), { created_at: day(4), pull_request: {} }), keep: false },
      { raw: 'garbage', keep: true },
      rawIssue(3, day(3), { created_at: day(3), pull_request: {} }),
    ];
    const detail = vi.fn((number) => rawPull(number, day(5), { created_at: day(number) }));
    const service = serviceWith({ '/a': paged(listed) }, { needsDetail: true, detail });
    const input = request([context('/a')], { kind: 'pull', people: 'reviewRequested' });

    const pages = await readAll(input, { resolveService: async () => service });

    expect(pages.flatMap((page) => page.items).map((item) => item.number)).toEqual([5, 3]);
    expect(detail.mock.calls.map((call) => call[0])).toEqual([5, 3]);
  });

  describe('when the host list changes between pages', () => {
    const issues = (numbers) => numbers.map((number) => rawIssue(number, day(1), {
      created_at: new Date(Date.UTC(2026, 9, 1) + number * 60_000).toISOString(),
    }));
    const range = (from, to) => Array.from({ length: from - to + 1 }, (_value, index) => from - index);
    const readTwice = async (before, after, size) => {
      resetReferencePageCache();
      let current = paged(issues(before), size);
      const service = { ...serviceWith({}), listReferenceCandidates: vi.fn(async (_directory, options) => {
        const page = current[options.page] ?? { items: [], hasMore: false };
        return { repo: REPO, entries: page.items.map((raw) => ({ raw, keep: true })), hasMore: page.hasMore, order: 'created', needsDetail: false };
      }) };
      const read = (cursor) => readReferencesAcross({
        input: { ...request([context('/a')]), cursor }, providerId: 'gitea', validateReadContext: healthy, resolveService: async () => service,
      });
      const shown = [];
      let page = await read(null);
      shown.push(...page.items);
      current = paged(issues(after), size);
      resetReferencePageCache();
      for (let guard = 0; page.hasMore && guard < 10; guard += 1) {
        page = await read(page.cursor);
        shown.push(...page.items);
      }
      return shown.map((item) => item.number);
    };

    it('keeps the next item when one already shown is closed', async () => {
      expect(await readTwice(range(60, 1), range(59, 1), 50)).toEqual(range(60, 1));
      expect(await readTwice(range(60, 1), range(59, 1), 30)).toEqual(range(60, 1));
    });

    it('shows no item twice when a new one is opened', async () => {
      expect(await readTwice(range(60, 1), range(61, 1), 50)).toEqual(range(60, 1));
    });
  });

  it('ends a page early at the read limit and goes on from there, so the list never ends before the host does', async () => {
    const pages = {};
    for (let page = 1; page <= 6; page += 1) {
      pages[page] = { items: Array.from({ length: 50 }, (_value, index) => ({ raw: rawIssue(1000 - page * 50 - index, day(5)), keep: false })), hasMore: true };
    }
    pages[7] = { items: [rawIssue(3, day(1), { created_at: day(1) })], hasMore: false };
    const service = serviceWith({ '/a': pages });
    const input = request([context('/a')]);
    const read = (cursor) => readReferencesAcross({
      input: { ...input, cursor }, providerId: 'gitea', validateReadContext: healthy, resolveService: async () => service,
    });

    const first = await read(null);
    expect(first.items).toEqual([]);
    expect(first.hasMore).toBe(true);
    expect(first.cursor).toEqual(expect.any(String));
    expect(service.listReferenceCandidates.mock.calls.map((call) => call[1].page)).toEqual([1, 2, 3, 4]);

    const second = await read(first.cursor);
    expect(second.items.map((item) => item.number)).toEqual([3]);
    expect(second).toMatchObject({ hasMore: false, cursor: null });
    expect(service.listReferenceCandidates.mock.calls.map((call) => call[1].page)).toEqual([1, 2, 3, 4, 5, 6, 7]);
  });

  it('stops a page where a folder cannot be read further, so no later item jumps ahead of it', async () => {
    const empty = { items: Array.from({ length: 50 }, (_value, index) => ({ raw: rawIssue(900 - index, day(5), { created_at: day(30) }), keep: false })), hasMore: true };
    const service = serviceWith({
      '/a': { 1: empty, 2: empty, 3: empty, 4: empty, 5: { items: [rawIssue(1, day(5), { created_at: day(25) })], hasMore: false } },
      '/b': paged(Array.from({ length: 5 }, (_value, index) => rawIssue(100 - index, day(5), { created_at: day(20 - index) }))),
    });
    const input = request([context('/a'), context('/b')]);

    const pages = await readAll(input, { resolveService: async () => service });

    expect(pages.flatMap((page) => page.items).map(keyOf)).toEqual(['/a#1', '/b#100', '/b#99', '/b#98', '/b#97', '/b#96']);
  });

  it('reads each folder again once its repository or binding changes, even within the cache time', async () => {
    const service = serviceWith({ '/a': paged([rawIssue(1, day(1))]) });
    const read = (overrides) => readReferencesAcross({
      input: request([{ ...context('/a'), ...overrides }]),
      providerId: 'gitea',
      validateReadContext: healthy,
      resolveService: async () => service,
    });

    await read({});
    await read({});
    expect(service.listReferenceCandidates).toHaveBeenCalledTimes(1);
    await read({ repositoryId: 'repo-replaced' });
    expect(service.listReferenceCandidates).toHaveBeenCalledTimes(2);
    await read({ repositoryId: 'repo-replaced', bindingRevision: 2 });
    expect(service.listReferenceCandidates).toHaveBeenCalledTimes(3);
  });

  it('reports each folder it could not read and still answers the others', async () => {
    const failures = {
      '/signed-out': Object.assign(new Error('signed out'), { status: 401 }),
      '/stale': Object.assign(new Error('stale'), { code: 'SOURCE_CONTROL_BINDING_STALE' }),
    };
    const failureCalls = [];
    const service = serviceWith({
      '/ok': paged([rawIssue(1, day(1))]),
      '/no-repo': { 1: { error: Object.assign(new Error('no repo'), { code: 'GITEA_NO_REPOSITORY' }) } },
      '/broken': { 1: { error: new Error('boom') } },
    });
    const input = request([context('/ok'), context('/signed-out'), context('/no-repo'), context('/stale'), context('/broken'), context('/empty')]);
    vi.spyOn(console, 'error').mockImplementation(() => {});
    const page = await readReferencesAcross({
      input,
      providerId: 'gitea',
      validateReadContext: async (candidate) => {
        if (failures[candidate.directory]) throw failures[candidate.directory];
        if (candidate.directory === '/empty') return null;
        return { ...candidate, primaryRemote: 'origin' };
      },
      resolveService: async () => service,
      onFolderFailure: async (error, identity) => { failureCalls.push({ error, identity }); },
    });

    expect(page.items.map((item) => item.number)).toEqual([1]);
    expect(failureCalls).toContainEqual({
      error: expect.objectContaining({ status: 401 }),
      identity: expect.objectContaining({ directory: '/signed-out', instance: ORIGIN, accountId: 'acct-1' }),
    });
    expect(page.repositories).toEqual([
      { directory: '/ok', status: 'included', repo: { owner: 'acme', repo: 'app', url: `${ORIGIN}/acme/app` } },
      { directory: '/signed-out', status: 'disconnected' },
      { directory: '/no-repo', status: 'no-repo' },
      { directory: '/stale', status: 'invalid-context' },
      { directory: '/broken', status: 'error' },
      { directory: '/empty', status: 'invalid-context' },
    ]);
    expect(page.hasMore).toBe(false);
  });

  describe('pull requests read one by one', () => {
    const listed = (directory) => [3, 2, 1].map((number) => rawIssue(number, day(5), {
      created_at: day(number), pull_request: { merged: false }, html_url: `${ORIGIN}${directory}/pulls/${number}`,
    }));
    const searchWith = (detail) => {
      const service = serviceWith({ '/a': paged(listed('/a')), '/b': paged(listed('/b')) }, { needsDetail: true, detail });
      const failureCalls = [];
      const read = () => readReferencesAcross({
        input: request([context('/a', 'acct-a'), context('/b', 'acct-b')], { kind: 'pull', people: 'created' }),
        providerId: 'gitea',
        validateReadContext: healthy,
        resolveService: async (trusted) => ({
          ...service,
          readPullDetail: vi.fn(async (repo, number) => detail(trusted.directory, number)),
        }),
        onFolderFailure: async (error, identity) => { failureCalls.push({ error, identity }); },
      });
      return { read, failureCalls };
    };

    it('drops only a pull request the host no longer has', async () => {
      const { read, failureCalls } = searchWith((directory, number) => {
        if (directory === '/a' && number === 2) throw Object.assign(new Error('gone'), { status: 404 });
        return rawPull(number, day(5), { created_at: day(number) });
      });

      const page = await read();

      expect(page.items.map(keyOf)).toEqual(['/a#3', '/b#3', '/b#2', '/a#1', '/b#1']);
      expect(page.items[0]).toMatchObject({ head: 'feature', base: 'main', headSha: 'a'.repeat(40) });
      expect(page.repositories.map((entry) => entry.status)).toEqual(['included', 'included']);
      expect(failureCalls).toEqual([]);
    });

    it('reports the folder as disconnected and hands the refusal on when a detail read is refused', async () => {
      const refused = Object.assign(new Error('invalid token'), { status: 401 });
      const { read, failureCalls } = searchWith((directory, number) => {
        if (directory === '/a') throw refused;
        return rawPull(number, day(5), { created_at: day(number) });
      });

      const page = await read();

      expect(page.items.map(keyOf)).toEqual(['/b#3', '/b#2', '/b#1']);
      expect(page.repositories).toEqual([
        { directory: '/a', status: 'disconnected' },
        { directory: '/b', status: 'included', repo: { owner: 'acme', repo: 'app', url: `${ORIGIN}/acme/app` } },
      ]);
      expect(failureCalls).toEqual([{ error: refused, identity: expect.objectContaining({ directory: '/a', accountId: 'acct-a' }) }]);
    });

    it('reports the folder as failed when the host fails a detail read', async () => {
      vi.spyOn(console, 'error').mockImplementation(() => {});
      const { read } = searchWith((directory, number) => {
        if (directory === '/a') throw Object.assign(new Error('unavailable'), { status: 503 });
        return rawPull(number, day(5), { created_at: day(number) });
      });

      const page = await read();

      expect(page.items.map(keyOf)).toEqual(['/b#3', '/b#2', '/b#1']);
      expect(page.repositories.map((entry) => [entry.directory, entry.status])).toEqual([['/a', 'error'], ['/b', 'included']]);
    });
  });

  it('answers an empty page for discussions, which these providers do not keep', async () => {
    const input = request([context('/a'), context('/b')], { kind: 'discussion' });
    const page = await readReferencesAcross({
      input,
      providerId: 'gitea',
      validateReadContext: () => { throw new Error('should not be read'); },
      resolveService: () => { throw new Error('should not be read'); },
    });
    expect(page).toEqual({
      items: [],
      cursor: null,
      hasMore: false,
      total: 0,
      repositories: [{ directory: '/a', status: 'no-repo' }, { directory: '/b', status: 'no-repo' }],
    });
  });

  it('refuses a cursor it did not write, or one written for another search', async () => {
    const service = serviceWith({ '/a': paged(Array.from({ length: 40 }, (_value, index) => rawIssue(40 - index, day(1)))) });
    const read = (input, cursor) => readReferencesAcross({
      input: { ...input, cursor }, providerId: 'gitea', validateReadContext: healthy, resolveService: async () => service,
    });
    const first = await read(request([context('/a')]), null);
    expect(first.hasMore).toBe(true);

    for (const cursor of ['30', 'abc!', Buffer.from('{"version":1}').toString('base64url')]) {
      await expect(read(request([context('/a')]), cursor)).rejects.toMatchObject({ status: 400, code: 'INVALID_REFERENCES_CURSOR' });
    }
    await expect(read(request([context('/a')], { query: 'other' }), first.cursor))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_REFERENCES_CURSOR' });
    await expect(read(request([{ ...context('/a'), bindingRevision: 2 }]), first.cursor))
      .rejects.toMatchObject({ status: 400, code: 'INVALID_REFERENCES_CURSOR' });
  });
});
