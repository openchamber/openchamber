import { describe, expect, it } from 'vitest';

import {
  buildReferenceSearchQuery, fetchDiscussionDetail, fetchReferenceDetail, readPullStatusRefs,
  readReferencePeople, readReferenceState, reviewCommentExcerpt, searchGitHubReferences, searchGitHubReferencesAcross, toReference,
} from './reference-search.js';
import { parseReferenceLink, parseReferenceLookup } from './reference-links.js';

const origin = { owner: 'acme', repo: 'app', source: 'origin' };
const upstream = { owner: 'Upstream', repo: 'App', source: 'upstream' };
const repos = [origin, upstream];

const common = (number, repository = { name: 'app', owner: { login: 'acme' } }) => ({
  number,
  title: `Item ${number}`,
  url: `https://github.com/acme/app/issues/${number}`,
  createdAt: '2026-09-01T10:00:00Z',
  updatedAt: '2026-09-30T10:00:00Z',
  body: 'Steps to reproduce',
  author: { login: 'octo', avatarUrl: 'https://avatars/octo' },
  labels: { nodes: [{ name: 'bug', color: 'd73a4a' }, null] },
  comments: { totalCount: 4 },
  repository,
});

describe('buildReferenceSearchQuery', () => {
  it('lists open items of one kind across the network, newest activity first', () => {
    expect(buildReferenceSearchQuery({ repos, kind: 'issue', state: 'open', people: 'any', text: '' }))
      .toBe('repo:acme/app repo:Upstream/App is:issue is:open sort:updated-desc');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'open', people: 'reviewRequested', text: ' crash ' }))
      .toBe('repo:acme/app is:pr is:open sort:updated-desc review-requested:@me crash');
  });

  it('combines a state with whose items they are', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'closed', people: 'created', text: '' }))
      .toBe('repo:acme/app is:pr is:closed sort:updated-desc author:@me');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'merged', people: 'assigned', text: '' }))
      .toBe('repo:acme/app is:pr is:merged sort:updated-desc assignee:@me');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'all', people: 'any', text: '' }))
      .toBe('repo:acme/app is:issue sort:updated-desc');
  });

  it('reads issue-only nonsense as the nearest list: merged as closed, review requests as anyone', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'merged', people: 'reviewRequested', text: '' }))
      .toBe('repo:acme/app is:issue is:closed sort:updated-desc');
  });

  it('leaves state and sort to the user when their text sets them', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'assigned', text: 'is:closed sort:created-asc' }))
      .toBe('repo:acme/app is:issue assignee:@me is:closed sort:created-asc');
  });

  it('leaves the people qualifier to the user when their text names whose items to show', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'open', people: 'assigned', text: 'assignee:octocat' }))
      .toBe('repo:acme/app is:pr is:open sort:updated-desc assignee:octocat');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'open', people: 'reviewRequested', text: 'review-requested:@me' }))
      .toBe('repo:acme/app is:pr is:open sort:updated-desc review-requested:@me');
    // Any of the people qualifiers counts, whatever its case.
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'open', people: 'created', text: 'AUTHOR:@me crash' }))
      .toBe('repo:acme/app is:pr is:open sort:updated-desc AUTHOR:@me crash');
  });

  it('adds the people qualifier when the text names no one', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'open', people: 'assigned', text: 'crash' }))
      .toBe('repo:acme/app is:pr is:open sort:updated-desc assignee:@me crash');
  });

  it('still skips a people filter that does not apply to the kind', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'reviewRequested', text: 'crash' }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc crash');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'discussion', state: 'open', people: 'assigned', text: '' }))
      .toBe('repo:acme/app is:open sort:updated-desc');
  });

  it('searches discussions as their own type: no kind, unanswered as open questions, no assignee', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'discussion', state: 'unanswered', people: 'assigned', text: '' }))
      .toBe('repo:acme/app is:open is:unanswered sort:updated-desc');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'discussion', state: 'closed', people: 'created', text: 'category:Ideas' }))
      .toBe('repo:acme/app is:closed sort:updated-desc author:@me category:Ideas');
    // Only a discussion is unanswered; elsewhere that reads as open.
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'unanswered', people: 'any', text: '' }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'discussion', state: 'open', people: 'any', text: 'is:answered' }))
      .toBe('repo:acme/app sort:updated-desc is:answered');
  });

  it('narrows a page to every label, quoted so spaces and colons stay one term', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '', labels: ['bug'] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc label:"bug"');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'pull', state: 'open', people: 'any', text: '', labels: ['bug', 'good first issue'] }))
      .toBe('repo:acme/app is:pr is:open sort:updated-desc label:"bug" label:"good first issue"');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '', labels: ['area: server'] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc label:"area: server"');
  });

  it('escapes a quote in a label and leaves out one the user already names', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '', labels: ['say "hi"'] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc label:"say \\"hi\\""');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '', labels: ['a\\b'] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc label:"a\\\\b"');
    // A label the text already sets is not set twice, whatever its case.
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: 'Label:"BUG"', labels: ['bug', 'ui'] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc label:"ui" Label:"BUG"');
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: 'labels:bug crash', labels: ['bug', 'ui'] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc label:"ui" labels:bug crash');
  });

  it('adds no label qualifier for an empty set', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '', labels: [] }))
      .toBe('repo:acme/app is:issue is:open sort:updated-desc');
  });

  it('carries no label qualifier on a discussion search', () => {
    expect(buildReferenceSearchQuery({ repos: [origin], kind: 'discussion', state: 'open', people: 'any', text: '', labels: ['bug', 'good first issue'] }))
      .toBe('repo:acme/app is:open sort:updated-desc');
  });

  it('reads unknown values as open and anyone', () => {
    expect(readReferenceState('everything')).toBe('open');
    expect(readReferenceState('merged')).toBe('merged');
    expect(readReferenceState('unanswered')).toBe('unanswered');
    expect(readReferencePeople('everyone')).toBe('any');
    expect(readReferencePeople('created')).toBe('created');
  });
});

describe('readPullStatusRefs', () => {
  it('reads `owner/repo#number` refs without a host as github.com', () => {
    expect(readPullStatusRefs('acme/app#1,  Upstream/App#42 ,acme/app#1')).toEqual([
      { owner: 'acme', repo: 'app', number: 1 },
      { owner: 'Upstream', repo: 'App', number: 42 },
    ]);
  });

  it('carries an enterprise host, normalised, and keeps same-numbered refs on different hosts apart', () => {
    expect(readPullStatusRefs('acme/app#1@GHE.Example.com')).toEqual([{ owner: 'acme', repo: 'app', number: 1, host: 'ghe.example.com' }]);
    expect(readPullStatusRefs('acme/app#1@ghe.example.com,acme/app#1')).toEqual([
      { owner: 'acme', repo: 'app', number: 1, host: 'ghe.example.com' },
      { owner: 'acme', repo: 'app', number: 1 },
    ]);
  });

  it('treats an explicit github.com host as the default', () => {
    expect(readPullStatusRefs('acme/app#1@github.com,acme/app#2@github.com')).toEqual([
      { owner: 'acme', repo: 'app', number: 1 },
      { owner: 'acme', repo: 'app', number: 2 },
    ]);
  });

  it('rejects an empty, malformed, or oversized list', () => {
    expect(readPullStatusRefs('')).toBeNull();
    expect(readPullStatusRefs('acme/app#x')).toBeNull();
    expect(readPullStatusRefs('acme/app')).toBeNull();
    expect(readPullStatusRefs('acme/app#1@a@b')).toBeNull();
    expect(readPullStatusRefs(Array.from({ length: 31 }, (_, index) => `acme/app#${index + 1}`).join(','))).toBeNull();
  });
});
describe('searchGitHubReferencesAcross', () => {
  const entries = Array.from({ length: 85 }, (_value, index) => ({ owner: 'acme', repo: `repo${index}`, source: 'origin', directory: `/folder/${index}` }));
  const node = (number, repo, updatedAt) => ({ __typename: 'Issue', ...common(number, { name: repo, owner: { login: 'acme' } }), updatedAt, state: 'OPEN', stateReason: null });
  const options = { kind: 'issue', state: 'open', people: 'any', text: '', onGroupError: async (_group, error) => { throw error; } };

  it('chunks at 40 repos, merges pages, and resumes only unfinished searches with stable totals', async () => {
    const calls = [];
    let active = 0;
    let maximum = 0;
    const octokit = { graphql: async (_query, variables) => {
      active++;
      maximum = Math.max(maximum, active);
      await Promise.resolve();
      calls.push(variables);
      active--;
      const firstRepo = variables.q.match(/repo:acme\/(repo\d+)/)[1];
      const ongoing = firstRepo === 'repo0' && !variables.after;
      return { search: { issueCount: 10, pageInfo: { hasNextPage: ongoing, endCursor: ongoing ? 'next' : null },
        nodes: [node(Number(firstRepo.slice(4)) + 1, firstRepo, firstRepo === 'repo0' ? '2026-01-01' : '2026-02-01')],
      } };
    } };
    const groups = [{ accountId: 'a', octokit, repos: entries }];
    const page = await searchGitHubReferencesAcross({ ...options, groups });
    expect(calls.map((call) => call.q.match(/repo:/g).length)).toEqual([40, 40, 5]);
    expect(maximum).toBeLessThanOrEqual(4);
    expect(page.items.map((item) => item.number)).toEqual([41, 81, 1]);
    expect(page.items[0].directory).toBe('/folder/40');
    expect(page.total).toBe(30);
    expect(page.hasMore).toBe(true);
    const next = await searchGitHubReferencesAcross({ ...options, groups, cursor: page.cursor });
    expect(calls).toHaveLength(4);
    expect(calls[3].after).toBe('next');
    expect(next).toMatchObject({ total: 30, hasMore: false, cursor: null });
    for (const cursor of ['bad!', Buffer.from('{}').toString('base64url'), Buffer.from(JSON.stringify({ ...JSON.parse(Buffer.from(page.cursor, 'base64url')), extra: true })).toString('base64url')]) {
      await expect(searchGitHubReferencesAcross({ ...options, groups, cursor })).rejects.toMatchObject({ status: 400 });
    }
    await expect(searchGitHubReferencesAcross({ ...options, groups, text: 'changed', cursor: page.cursor })).rejects.toMatchObject({ status: 400 });
    expect(calls).toHaveLength(4);
  });

  it('looks up numbers across many repos in bounded documents and URLs only in their repository', async () => {
    const calls = [];
    const octokit = { graphql: async (_query, variables) => {
      calls.push(variables);
      return Object.fromEntries(Object.keys(variables).filter((key) => /^n\d+$/.test(key)).map((key) => [
        `a${key.slice(1)}`, { issueOrPullRequest: node(7, variables[key], '2026-02-01') },
      ]));
    } };
    const groups = [{ accountId: 'a', octokit, repos: entries }];
    const page = await searchGitHubReferencesAcross({ ...options, groups, text: '#7' });
    expect(page).toMatchObject({ total: 85, hasMore: false, cursor: null });
    expect(calls.map((call) => Object.keys(call).filter((key) => /^n\d+$/.test(key)).length)).toEqual([40, 40, 5]);
    calls.length = 0;
    const url = await searchGitHubReferencesAcross({ ...options, groups, text: 'https://github.com/acme/repo41/issues/7' });
    expect(url.items).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].n0).toBe('repo41');
    calls.length = 0;
    const enterprise = [{ accountId: 'e', octokit, host: 'ghe.example.com', repos: entries }];
    const own = await searchGitHubReferencesAcross({ ...options, groups: enterprise, text: 'https://ghe.example.com/acme/repo41/pull/7' });
    expect(own.items).toHaveLength(1);
    expect(calls).toHaveLength(1);
    expect(calls[0].n0).toBe('repo41');
    const searched = [];
    const searchOnly = { graphql: async (_query, variables) => {
      searched.push(variables);
      return { search: { issueCount: 0, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] } };
    } };
    await searchGitHubReferencesAcross({ ...options, groups: [{ ...enterprise[0], octokit: searchOnly }], text: 'https://www.github.com/acme/repo41/pull/7' });
    expect(searched.length).toBeGreaterThan(0);
    expect(searched.every((call) => typeof call.q === 'string')).toBe(true);
    searched.length = 0;
    calls.length = 0;
    const mixed = [enterprise[0], { accountId: 'p', octokit: searchOnly, host: 'github.com', repos: entries }];
    const pasted = await searchGitHubReferencesAcross({ ...options, groups: mixed, text: 'https://ghe.example.com/acme/repo41/pull/7' });
    expect(pasted.items).toHaveLength(1);
    expect(searched).toHaveLength(0);
  });

  it('keeps every page newest first, holding back what a quieter search read until the busier one passes it', async () => {
    const calls = [];
    const pagesOf = {
      repo0: { null: { more: 'a2', nodes: [node(1, 'repo0', '2026-10-05'), node(2, 'repo0', '2026-10-04')] }, a2: { more: null, nodes: [node(3, 'repo0', '2026-10-03')] } },
      repo1: { null: { more: null, nodes: [node(4, 'repo1', '2026-10-01'), node(5, 'repo1', '2026-09-01')] } },
    };
    const octokit = (repo) => ({ graphql: async (_query, variables) => {
      calls.push(`${repo}:${variables.after}`);
      const page = pagesOf[repo][String(variables.after)];
      return { search: { issueCount: page.nodes.length, pageInfo: { hasNextPage: page.more !== null, endCursor: page.more }, nodes: page.nodes } };
    } });
    const groups = [
      { accountId: 'a', octokit: octokit('repo0'), repos: entries.slice(0, 1) },
      { accountId: 'b', octokit: octokit('repo1'), repos: entries.slice(1, 2) },
    ];
    const first = await searchGitHubReferencesAcross({ ...options, groups });
    expect(first.items.map((item) => item.number)).toEqual([1, 2]);
    expect(first.hasMore).toBe(true);
    const second = await searchGitHubReferencesAcross({ ...options, groups, cursor: first.cursor });
    expect(second.items.map((item) => item.number)).toEqual([3, 4, 5]);
    expect(second).toMatchObject({ hasMore: false, cursor: null });
    expect(calls).toEqual(['repo0:null', 'repo1:null', 'repo0:a2', 'repo1:null']);
  });

  it('pins a single search to its query too, and rejects a bare GitHub cursor', async () => {
    const octokit = { graphql: async (_query, variables) => ({ search: {
      issueCount: 31, pageInfo: { hasNextPage: !variables.after, endCursor: variables.after ? null : 'next' }, nodes: [node(variables.after ? 3 : 1, 'repo0', '2026-01-01')],
    } }) };
    const groups = [{ accountId: 'a', octokit, repos: entries.slice(0, 1) }];
    const first = await searchGitHubReferencesAcross({ ...options, groups });
    expect(first).toMatchObject({ hasMore: true, total: 31 });
    const second = await searchGitHubReferencesAcross({ ...options, groups, cursor: first.cursor });
    expect(second.items.map((item) => item.number)).toEqual([3]);
    await expect(searchGitHubReferencesAcross({ ...options, groups, cursor: 'next' })).rejects.toMatchObject({ status: 400 });
    await expect(searchGitHubReferencesAcross({ ...options, groups: [...groups, { accountId: 'b', octokit, repos: entries.slice(1, 2) }], cursor: first.cursor }))
      .rejects.toMatchObject({ status: 400 });
  });

  it('pins the label filter in the cursor, so a later page is never read against another set', async () => {
    const octokit = { graphql: async (_query, variables) => ({
      search: variables.after
        ? { issueCount: 3, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [] }
        : { issueCount: 3, pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [node(1, 'repo0', '2026-03-01')] },
    }) };
    const groups = [{ accountId: 'a', octokit, repos: entries.slice(0, 1) }];
    const first = await searchGitHubReferencesAcross({ ...options, labels: ['bug'], groups });
    expect(first.cursor).not.toBeNull();
    await expect(searchGitHubReferencesAcross({ ...options, labels: ['bug', 'ui'], groups, cursor: first.cursor }))
      .rejects.toMatchObject({ status: 400 });
    const second = await searchGitHubReferencesAcross({ ...options, labels: ['bug'], groups, cursor: first.cursor });
    expect(second.items).toEqual([]);
    expect(second.hasMore).toBe(false);
  });
});

describe('searchGitHubReferences', () => {
  it('reads a pasted number or link as that one item, whatever labels the page is narrowed to', async () => {
    const queries = [];
    const octokit = { graphql: async (query, variables) => {
      queries.push({ query, variables });
      return { a0: { issueOrPullRequest: { __typename: 'Issue', ...common(7), state: 'OPEN', stateReason: null } } };
    } };
    const number = await searchGitHubReferences({ octokit, repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '#7', labels: ['bug', 'ui'], cursor: null });
    expect(number.items.map((item) => item.number)).toEqual([7]);
    // A lookup runs one document of its own; the label filter never reaches it.
    expect(queries).toHaveLength(1);
    expect(queries[0].query).toContain('ReferenceLookup');
    expect(queries[0].query).not.toContain('search(');
    expect(JSON.stringify(queries[0].variables)).not.toContain('label');

    const link = await searchGitHubReferences({
      octokit, repos, kind: 'issue', state: 'open', people: 'any', text: 'https://github.com/acme/app/issues/7', labels: ['bug'], cursor: null,
    });
    expect(link.items.map((item) => item.number)).toEqual([7]);
    expect(queries).toHaveLength(2);
    expect(queries[1].query).toContain('ReferenceLookup');
  });

  it('shows every label of an item with eight, so the label editor starts from all of them', async () => {
    const names = ['bug', 'checkout', 'payments', 'regression', 'priority: high', 'needs-repro', 'customer-reported', 'release-blocker'];
    // Like GitHub, the stand-in answers at most as many labels as the query asks for.
    const octokit = { graphql: async (query) => {
      const asked = Number(query.match(/labels\(first: (\d+)\)/)[1]);
      const item = { __typename: 'Issue', ...common(12), labels: { nodes: names.slice(0, asked).map((name) => ({ name, color: 'ededed' })) }, state: 'OPEN', stateReason: null };
      return { search: { issueCount: 1, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [item] } };
    } };

    const page = await searchGitHubReferences({ octokit, repos: [origin], kind: 'issue', state: 'open', people: 'any', text: '', cursor: null });

    expect(page.items[0].labels.map((label) => label.name)).toEqual(names);
  });
});


describe('parseReferenceLink', () => {
  it('names the repository and number of a link on the host', () => {
    expect(parseReferenceLink('https://github.com/dotnet/runtime/issues/118826', 'github.com')).toEqual({ owner: 'dotnet', repo: 'runtime', number: 118826 });
    expect(parseReferenceLink('https://www.github.com/dotnet/runtime/pull/7/files', 'github.com')).toEqual({ owner: 'dotnet', repo: 'runtime', number: 7 });
    expect(parseReferenceLink('https://ghe.example.com/a/b/issues/1', 'ghe.example.com')).toEqual({ owner: 'a', repo: 'b', number: 1 });
  });

  it('refuses another host and anything that is no link to an item', () => {
    expect(parseReferenceLink('https://ghe.example.com/a/b/issues/1', 'github.com')).toBeNull();
    expect(parseReferenceLink('#12', 'github.com')).toBeNull();
    expect(parseReferenceLink('https://github.com/a/b', 'github.com')).toBeNull();
  });

  it('matches an Enterprise host by its full name, www prefix included', () => {
    expect(parseReferenceLink('https://www.ghe.example.com/a/b/pull/3', 'www.ghe.example.com')).toEqual({ owner: 'a', repo: 'b', number: 3 });
    expect(parseReferenceLink('https://www.ghe.example.com/a/b/pull/3', 'ghe.example.com')).toBeNull();
    expect(parseReferenceLink('https://other.example.com/a/b/pull/3', 'ghe.example.com')).toBeNull();
    expect(parseReferenceLink('https://ghe.example.com:443/a/b/pull/3', 'ghe.example.com')).toEqual({ owner: 'a', repo: 'b', number: 3 });
  });
});

describe('parseReferenceLookup', () => {
  it('looks a number up in every repo of the network', () => {
    expect(parseReferenceLookup('#42', repos)).toEqual({ number: 42, repos, family: 'item' });
    expect(parseReferenceLookup(' 42 ', repos)).toEqual({ number: 42, repos, family: 'item' });
    // The discussions list reads a number as a discussion.
    expect(parseReferenceLookup('#42', repos, 'discussion')).toEqual({ number: 42, repos, family: 'discussion' });
  });

  it('looks a link up only in its own repo, whatever its kind', () => {
    expect(parseReferenceLookup('https://github.com/upstream/app/pull/7/files', repos)).toEqual({ number: 7, repos: [upstream], family: 'item' });
    expect(parseReferenceLookup('github.com/acme/app/issues/3', repos)).toEqual({ number: 3, repos: [origin], family: 'item' });
    expect(parseReferenceLookup('https://github.com/other/repo/issues/3', repos)).toEqual({ number: 3, repos: [], family: 'item' });
  });

  it('looks a link up in a renamed repo under its old or new name', () => {
    const renamed = { owner: 'acme', repo: 'app-renamed', source: 'origin', renamedFrom: { owner: 'acme', repo: 'app' } };
    expect(parseReferenceLookup('https://github.com/acme/app/pull/7', [renamed])).toEqual({ number: 7, repos: [renamed], family: 'item' });
    expect(parseReferenceLookup('https://github.com/acme/app-renamed/pull/7', [renamed])).toEqual({ number: 7, repos: [renamed], family: 'item' });
  });

  it('looks a discussion link up only in the discussions list, and searches a link of the other family as text', () => {
    expect(parseReferenceLookup('https://github.com/acme/app/discussions/5#discussioncomment-1', repos, 'discussion'))
      .toEqual({ number: 5, repos: [origin], family: 'discussion' });
    expect(parseReferenceLookup('https://github.com/acme/app/discussions/5', repos)).toBeNull();
    expect(parseReferenceLookup('https://github.com/acme/app/issues/5', repos, 'discussion')).toBeNull();
  });

  it('treats anything else as search text', () => {
    expect(parseReferenceLookup('crash on 42', repos)).toBeNull();
    expect(parseReferenceLookup('', repos)).toBeNull();
  });
});

describe('toReference', () => {
  it('maps an issue with GitHub close reasons', () => {
    const open = toReference({ __typename: 'Issue', ...common(1), state: 'OPEN', stateReason: null }, repos);
    expect(open).toEqual({
      kind: 'issue',
      number: 1,
      title: 'Item 1',
      url: 'https://github.com/acme/app/issues/1',
      body: 'Steps to reproduce',
      bodyTruncated: false,
      createdAt: '2026-09-01T10:00:00Z',
      updatedAt: '2026-09-30T10:00:00Z',
      author: { login: 'octo', avatarUrl: 'https://avatars/octo' },
      labels: [{ name: 'bug', color: 'd73a4a' }],
      commentCount: 4,
      sourceRepo: { owner: 'acme', repo: 'app', source: 'origin' },
      state: 'open',
    });
    expect(toReference({ __typename: 'Issue', ...common(2), state: 'CLOSED', stateReason: 'NOT_PLANNED' }, repos)?.state).toBe('not_planned');
    expect(toReference({ __typename: 'Issue', ...common(3), state: 'CLOSED', stateReason: 'COMPLETED' }, repos)?.state).toBe('completed');
    expect(toReference({ __typename: 'Issue', ...common(4), state: 'CLOSED', stateReason: 'DUPLICATE' }, repos)?.state).toBe('duplicate');
  });

  it('maps a PR with its branches and head repo', () => {
    const pull = toReference({
      __typename: 'PullRequest',
      ...common(9, { name: 'app', owner: { login: 'upstream' } }),
      state: 'OPEN',
      isDraft: true,
      headRefName: 'fix/crash',
      baseRefName: 'main',
      headRefOid: 'abc',
      headRepository: { name: 'app', url: 'https://github.com/acme/app', sshUrl: 'git@github.com:acme/app.git', owner: { login: 'acme' } },
    }, repos);
    expect(pull).toMatchObject({
      kind: 'pull',
      number: 9,
      state: 'open',
      draft: true,
      head: 'fix/crash',
      base: 'main',
      sourceRepo: { owner: 'Upstream', repo: 'App', source: 'upstream' },
      headRepo: { owner: 'acme', repo: 'app', url: 'https://github.com/acme/app', cloneUrl: 'https://github.com/acme/app.git', sshUrl: 'git@github.com:acme/app.git' },
    });
    expect(toReference({
      __typename: 'PullRequest',
      ...common(10),
      state: 'MERGED',
      isDraft: false,
      headRefName: 'a',
      baseRefName: 'main',
      headRefOid: 'abc',
      headRepository: null,
    }, repos)).toMatchObject({ state: 'merged', headRepo: null });
  });

  it('cuts a very long description for the preview', () => {
    const issue = toReference({ __typename: 'Issue', ...common(4), body: 'x'.repeat(25_000), state: 'OPEN', stateReason: null }, repos);
    expect(issue?.body).toHaveLength(20_000);
    expect(issue?.bodyTruncated).toBe(true);
  });

  it('maps a discussion with its category, close reason and answer', () => {
    const node = (number, overrides = {}) => ({
      __typename: 'Discussion',
      ...common(number),
      url: `https://github.com/acme/app/discussions/${number}`,
      closed: false,
      stateReason: null,
      isAnswered: false,
      locked: false,
      upvoteCount: 3,
      category: { name: 'Q&A', emojiHTML: '<div>🙏</div>', isAnswerable: true },
      ...overrides,
    });
    expect(toReference(node(5), repos)).toMatchObject({
      kind: 'discussion',
      number: 5,
      url: 'https://github.com/acme/app/discussions/5',
      state: 'open',
      answered: false,
      upvotes: 3,
      locked: false,
      category: { name: 'Q&A', emoji: '🙏', answerable: true },
      commentCount: 4,
    });
    // A category that takes no answers says nothing about one, and HTML that is no emoji is dropped.
    expect(toReference(node(6, { isAnswered: null, category: { name: 'Ideas', emojiHTML: '<div><img src=x></div>', isAnswerable: false } }), repos))
      .toMatchObject({ answered: null, category: { name: 'Ideas', emoji: null, answerable: false } });
    expect(toReference(node(7, { closed: true, stateReason: 'OUTDATED' }), repos)?.state).toBe('outdated');
    expect(toReference(node(8, { closed: true, stateReason: 'DUPLICATE' }), repos)?.state).toBe('duplicate');
    // Closed before GitHub kept reasons: resolved, GitHub's default.
    expect(toReference(node(9, { closed: true, stateReason: null }), repos)?.state).toBe('resolved');
  });

  it('rejects nodes from other repos and malformed nodes', () => {
    expect(toReference({ __typename: 'Issue', ...common(5, { name: 'other', owner: { login: 'x' } }), state: 'OPEN', stateReason: null }, repos)).toBeNull();
    expect(toReference({ __typename: 'Issue', number: 'five' }, repos)).toBeNull();
    expect(toReference(null, repos)).toBeNull();
  });
});

describe('fetchReferenceDetail', () => {
  const threadAnswer = (item) => ({ repository: { pullRequest: { reviewThreads: item?.reviewThreads ?? { nodes: [] } } } });
  const reviewsAnswer = (nodes, { opinionated = [], latest = [], more = false } = {}) => ({
    reviews: { totalCount: nodes.length, nodes },
    latestOpinionatedReviews: { pageInfo: { hasNextPage: more }, nodes: opinionated },
    latestReviews: { pageInfo: { hasNextPage: false }, nodes: latest },
  });
  const graphqlReturning = (item, reviews = {}) => ({
    graphql: async (query) => (query.includes('query ReferenceThreads')
      ? threadAnswer(item)
      : String(query).includes('ReferenceReviews')
      ? { repository: { pullRequest: reviewsAnswer(reviews.nodes ?? item?.reviews?.nodes ?? [], reviews) } }
      : { repository: { issueOrPullRequest: item } }),
  });
  const author = { login: 'octo', avatarUrl: 'https://avatars/octo' };
  const pull = (reviews = [], threads = []) => ({
    __typename: 'PullRequest',
    number: 9,
    state: 'OPEN',
    reviewDecision: 'CHANGES_REQUESTED',
    headCommit: { nodes: [{ commit: { statusCheckRollup: { contexts: { nodes: [
      { __typename: 'CheckRun', databaseId: 1, name: 'test', status: 'COMPLETED', conclusion: 'FAILURE', startedAt: null, checkSuite: { app: { databaseId: 15368 } } },
      { __typename: 'CheckRun', databaseId: 2, name: 'lint', status: 'COMPLETED', conclusion: 'SUCCESS', startedAt: null, checkSuite: { app: { databaseId: 15368 } } },
    ] } } } }] },
    reviewRequests: { nodes: [
      { requestedReviewer: { __typename: 'User', login: 'hubot', avatarUrl: null } },
      { requestedReviewer: { __typename: 'Team' } },
      { requestedReviewer: null },
    ] },
    additions: 12,
    deletions: 3,
    changedFiles: 2,
    comments: { totalCount: 1, nodes: [{ author, body: 'first', createdAt: '2026-10-01T10:00:00Z', url: 'u1' }] },
    commits: { totalCount: 1, nodes: [{ commit: {
      oid: 'abc1234', messageHeadline: 'fix: the thing', committedDate: '2026-10-01T08:00:00Z', url: 'https://github.com/acme/app/commit/abc1234',
      author: { name: 'Octo Cat', user: author },
    } }] },
    reviews: { nodes: reviews },
    reviewThreads: { nodes: threads },
  });

  it('reads an issue with its comments', async () => {
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning({
      __typename: 'Issue',
      number: 3,
      comments: { totalCount: 80, nodes: [{ databaseId: 281474976710656, author: null, body: 'hi', createdAt: null, url: 'u', viewerCanUpdate: true, viewerCanDelete: false }] },
    }), owner: 'acme', repo: 'app', number: 3 });
    expect(detail).toEqual({
      number: 3,
      // A conversation comment is named by its REST id, not its node id, and says what may be done with it.
      comments: [{ author: null, body: 'hi', createdAt: null, url: 'u', path: null, line: null, review: null, id: '281474976710656', canUpdate: true, canDelete: false }],
      commentTotal: 80,
      pull: null,
    });
  });

  it.each([
    [null, undefined, undefined, undefined],
    ['READ', false, false, false],
    // Triage closes and labels pull requests, but GitHub refuses it a review dismissal.
    ['TRIAGE', true, false, false],
    ['WRITE', true, true, true],
  ])('keeps the preview readable with the viewer permission %s', async (viewerPermission, writeAccess, branchWriteAccess, canDismissReviews) => {
    const octokitWith = (item) => ({
      graphql: async (query) => (query.includes('query ReferenceThreads')
        ? threadAnswer(item)
        : { repository: { viewerPermission, issueOrPullRequest: item } }),
    });
    const issue = await fetchReferenceDetail({ octokit: octokitWith({
      __typename: 'Issue', number: 3, assignees: { nodes: [{ login: 'ann', avatarUrl: null }] },
      comments: { totalCount: 1, nodes: [{ author, body: 'hi', createdAt: null, url: 'u' }] },
    }), owner: 'acme', repo: 'app', number: 3 });
    const pullDetail = await fetchReferenceDetail({ octokit: octokitWith(pull()), owner: 'acme', repo: 'app', number: 9 });

    expect(issue.comments.map((comment) => comment.body)).toEqual(['hi']);
    expect(issue.assignees).toEqual([{ id: 'ann', login: 'ann' }]);
    expect(pullDetail.comments.map((comment) => comment.body)).toEqual(['first']);
    expect(issue.writeAccess).toBe(writeAccess);
    expect(pullDetail.writeAccess).toBe(writeAccess);
    // Triage edits an item's labels and assignees but cannot update, rebase or retarget its branch.
    expect(pullDetail.branchWriteAccess).toBe(branchWriteAccess);
    expect(pullDetail.pull?.canDismissReviews).toBe(canDismissReviews);
    const closed = await fetchReferenceDetail({ octokit: octokitWith({ ...pull(), state: 'CLOSED' }), owner: 'acme', repo: 'app', number: 9 });
    expect(closed.pull?.canDismissReviews).toBe(canDismissReviews === undefined ? undefined : false);
  });

  it('carries the bypass GitHub allows the viewer, and leaves it out when that read fails', async () => {
    const answering = (bypass) => ({
      graphql: async (query) => {
        if (query.includes('query MergeBypassHolds')) throw new Error('not allowed');
        if (query.includes('query MergeBypass(')) return bypass();
        return query.includes('query ReferenceThreads') ? threadAnswer(pull()) : { repository: { issueOrPullRequest: pull() } };
      },
    });
    const allowed = () => ({ repository: { pullRequest: {
      state: 'OPEN', isDraft: false, headRefOid: 'abc1234', mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED',
      viewerCanMergeAsAdmin: true, isInMergeQueue: false, mergeQueue: null,
    } } });
    const read = (bypass) => fetchReferenceDetail({ octokit: answering(bypass), owner: 'acme', repo: 'app', number: 9 });
    expect((await read(allowed)).pull.mergeBypass).toEqual({ headSha: 'abc1234', holds: [{ kind: 'unknown' }] });
    expect((await read(() => { throw new Error('timeout'); })).pull).not.toHaveProperty('mergeBypass');
  });

  it('merges a PR review into its comments, oldest first, with size and review', async () => {
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([
      { author, body: '', state: 'COMMENTED', createdAt: '2026-10-01T09:00:00Z', url: 'r1' },
      { author, body: '', state: 'APPROVED', createdAt: '2026-10-01T11:00:00Z', url: 'r2' },
    ], [{
      id: 'PRRT_one', isResolved: false, viewerCanResolve: true, viewerCanUnresolve: false, viewerCanReply: true,
      comments: { nodes: [{ author, body: 'nit', createdAt: '2026-10-01T09:00:00Z', url: 'c1', path: 'src/a.ts', line: null, originalLine: 7 }] },
    }])), owner: 'acme', repo: 'app', number: 9 });
    expect(detail?.comments.map((comment) => [comment.body, comment.review, comment.path, comment.line])).toEqual([
      ['nit', 'commented', 'src/a.ts', 7],
      ['first', null, null, null],
      ['', 'approved', null, null],
    ]);
    expect(detail?.pull).toEqual({
      reviewDecision: 'changes_requested',
      reviewers: [{ id: 'hubot', login: 'hubot', avatarUrl: undefined }],
      reviews: [
        { state: 'approved', author, submittedAt: '2026-10-01T11:00:00Z' },
        { state: 'commented', author, submittedAt: '2026-10-01T09:00:00Z' },
      ],
      reviewerStates: [
        { id: 'octo', login: 'octo', avatarUrl: 'https://avatars/octo', state: 'approved' },
        { id: 'hubot', login: 'hubot', avatarUrl: undefined, state: 'pending' },
      ],
      checks: expect.objectContaining({ state: 'failure', total: 2, success: 1, failure: 1 }),
      additions: 12,
      deletions: 3,
      changedFiles: 2,
      commits: [{
        sha: 'abc1234',
        headline: 'fix: the thing',
        author: { login: 'octo', avatarUrl: 'https://avatars/octo' },
        authorName: 'Octo Cat',
        committedAt: '2026-10-01T08:00:00Z',
        url: 'https://github.com/acme/app/commit/abc1234',
      }],
      commitTotal: 1,
      stack: null,
    });
  });

  it('reads one state per reviewer, the latest review deciding and outstanding requests pending', async () => {
    const ann = { login: 'ann', avatarUrl: 'https://avatars/ann' };
    const bo = { login: 'bo', avatarUrl: null };
    const di = { login: 'di', avatarUrl: null };
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([
      { author: ann, body: '', state: 'CHANGES_REQUESTED', createdAt: '2026-10-01T09:00:00Z', url: 'r1' },
      { author: bo, body: 'nit', state: 'COMMENTED', createdAt: '2026-10-01T09:30:00Z', url: 'r2' },
      { author: di, body: '', state: 'APPROVED', createdAt: '2026-10-01T10:30:00Z', url: 'r3' },
      { author: di, body: '', state: 'DISMISSED', createdAt: '2026-10-01T10:45:00Z', url: 'r4' },
      { author: ann, body: '', state: 'APPROVED', createdAt: '2026-10-01T11:00:00Z', url: 'r5' },
    ])), owner: 'acme', repo: 'app', number: 9 });
    // A team request names no person, so it has no state.
    expect(detail?.pull?.reviewerStates).toEqual([
      { id: 'ann', login: 'ann', avatarUrl: 'https://avatars/ann', state: 'approved' },
      { id: 'bo', login: 'bo', avatarUrl: undefined, state: 'commented' },
      { id: 'di', login: 'di', avatarUrl: undefined, state: 'pending' },
      { id: 'hubot', login: 'hubot', avatarUrl: undefined, state: 'pending' },
    ]);
  });

  // The cross-references come from their own query, so the detail query never carries them.
  const withTimeline = (item, timeline) => {
    const queries = [];
    return {
      queries,
      graphql: async (query) => {
        if (query.includes('query ReferenceThreads')) return threadAnswer(item);
        queries.push(query.includes('query ReferenceLinks') ? 'links' : 'other');
        if (!query.includes('query ReferenceLinks')) return { repository: { issueOrPullRequest: item } };
        if (timeline instanceof Error) throw timeline;
        return { repository: { issueOrPullRequest: timeline === undefined ? {} : { timelineItems: timeline } } };
      },
    };
  };
  const issueItem = { __typename: 'Issue', number: 3, comments: { totalCount: 0, nodes: [] } };

  it('selects no conflicting state fields from GitHub cross-reference sources', async () => {
    const octokit = withTimeline(issueItem, { nodes: [] });
    const graphql = octokit.graphql;
    let linksQuery;
    octokit.graphql = async (query) => {
      if (query.includes('query ReferenceLinks')) linksQuery = query;
      return graphql(query);
    };
    await fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 3, includeReferences: true });
    // GitHub returns IssueState and PullRequestState for the same response name.
    // GraphQL requires matching leaf types even in disjoint fragments.
    const issue = linksQuery?.match(/\.\.\. on Issue\s*\{\s*number[^{}]*/)?.[0];
    const pull = linksQuery?.match(/\.\.\. on PullRequest\s*\{\s*number[^{}]*/)?.[0];
    expect(issue).toContain('url');
    expect(pull).toContain('url');
    expect(issue).not.toMatch(/\bstate\b/);
    expect(pull).not.toMatch(/\bstate\b/);
  });

  it('reads the items that mention an issue, each with the repository it lives in', async () => {
    const detail = await fetchReferenceDetail({ octokit: withTimeline(issueItem, { nodes: [
      { createdAt: '2026-10-02T09:00:00Z', willCloseTarget: false, actor: author,
        source: { __typename: 'Issue', number: 21, title: 'Wire the thing', url: 'https://github.com/acme/app/issues/21', repository: { nameWithOwner: 'acme/app' } } },
      { createdAt: '2026-10-03T09:00:00Z', willCloseTarget: null, actor: null,
        source: { __typename: 'Issue', number: 2, title: 'From the library', url: 'https://github.com/upstream/lib/issues/2', repository: { nameWithOwner: 'upstream/lib' } } },
    ] }), owner: 'acme', repo: 'app', number: 3, includeReferences: true });
    expect(detail?.references).toEqual([
      { kind: 'issue', number: 21, title: 'Wire the thing', url: 'https://github.com/acme/app/issues/21', repo: 'acme/app', createdAt: '2026-10-02T09:00:00Z', author, willCloseTarget: false },
      // A reference may point into another repository than the item's own.
      { kind: 'issue', number: 2, title: 'From the library', url: 'https://github.com/upstream/lib/issues/2', repo: 'upstream/lib', createdAt: '2026-10-03T09:00:00Z', author: null },
    ]);
    // The reference is the detail's own, not the issue's pull half, which stays null.
    expect(detail?.pull).toBeNull();
  });

  it('reads a pull request cross-reference as a pull, keeping only the link fields', async () => {
    const detail = await fetchReferenceDetail({ octokit: withTimeline(pull(), { nodes: [{ createdAt: '2026-10-04T09:00:00Z', willCloseTarget: true, actor: author,
      source: { __typename: 'PullRequest', number: 12, title: 'Layer 12', state: 'MERGED', isDraft: false, url: 'https://github.com/acme/app/pull/12', repository: { nameWithOwner: 'acme/app' } } }] }),
    owner: 'acme', repo: 'app', number: 9, includeReferences: true });
    expect(detail?.references).toEqual([
      { kind: 'pull', number: 12, title: 'Layer 12', url: 'https://github.com/acme/app/pull/12', repo: 'acme/app', createdAt: '2026-10-04T09:00:00Z', author, willCloseTarget: true },
    ]);
  });

  it('reads no cross-references unless asked', async () => {
    const octokit = withTimeline(issueItem, { nodes: [{ createdAt: null, actor: null, source: { __typename: 'Issue', number: 21, url: 'https://github.com/acme/app/issues/21' } }] });
    const detail = await fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 3 });
    expect(detail).not.toHaveProperty('references');
    expect(octokit.queries).not.toContain('links');
  });

  it('leaves references off when the timeline answers nothing, on an issue or a pull request', async () => {
    const emptyIssue = await fetchReferenceDetail({ octokit: withTimeline(issueItem, { nodes: [] }), owner: 'acme', repo: 'app', number: 3, includeReferences: true });
    expect(emptyIssue).not.toHaveProperty('references');

    const emptyPull = await fetchReferenceDetail({ octokit: withTimeline(pull(), { nodes: null }), owner: 'acme', repo: 'app', number: 9, includeReferences: true });
    expect(emptyPull).not.toHaveProperty('references');

    // A host that does not answer the timeline at all reads the same way.
    const silent = await fetchReferenceDetail({ octokit: withTimeline(issueItem), owner: 'acme', repo: 'app', number: 3, includeReferences: true });
    expect(silent).not.toHaveProperty('references');
  });

  it('keeps the detail when the timeline request fails', async () => {
    const detail = await fetchReferenceDetail({
      octokit: withTimeline({ ...issueItem, comments: { totalCount: 1, nodes: [{ author, body: 'kept', createdAt: '2026-10-01T10:00:00Z', url: 'u1' }] } },
        Object.assign(new Error('Field timelineItems is unavailable'), { errors: [{ type: 'FORBIDDEN' }] })),
      owner: 'acme', repo: 'app', number: 3, includeReferences: true,
    });
    expect(detail).toMatchObject({ number: 3, commentTotal: 1, comments: [{ body: 'kept' }], pull: null });
    expect(detail).not.toHaveProperty('references');
  });

  it('drops a cross-reference node it cannot link or read, and keeps the usable ones', async () => {
    const detail = await fetchReferenceDetail({ octokit: withTimeline(issueItem, { nodes: [
      null,
      { createdAt: '2026-10-02T09:00:00Z', willCloseTarget: false, actor: null, source: null },
      // A source the query read no fields for carries no link.
      { createdAt: '2026-10-02T09:00:00Z', willCloseTarget: false, actor: null, source: { __typename: 'Discussion', number: 5 } },
      // No URL: nothing the preview could open.
      { createdAt: '2026-10-02T09:00:00Z', willCloseTarget: false, actor: null, source: { __typename: 'Issue', number: 22, title: 'No link' } },
      // Malformed: costs only its own row.
      { createdAt: 7, willCloseTarget: 'yes', actor: { login: 3 }, source: { __typename: 'Issue', number: 'x', url: 9 } },
      { createdAt: '2026-10-02T09:00:00Z', actor: null, source: { __typename: 'Issue', number: 21, url: 'https://github.com/acme/app/issues/21' } },
    ] }), owner: 'acme', repo: 'app', number: 3, includeReferences: true });
    expect(detail?.references).toEqual([
      { kind: 'issue', number: 21, url: 'https://github.com/acme/app/issues/21', createdAt: '2026-10-02T09:00:00Z', author: null },
    ]);
  });

  it('reads the stack a PR is a layer of, bottom first, and leaves it unknown where the host has none', async () => {
    const layer = (number, position, state = 'OPEN') => ({
      position,
      pullRequest: { number, title: `Layer ${number}`, url: `https://github.com/acme/app/pull/${number}`, state, isDraft: false, headRefName: `layer-${number}` },
    });
    const stacked = { ...pull(), stack: { number: 4, baseRefName: 'main', entries: { nodes: [layer(12, 2), layer(11, 1, 'MERGED'), layer(13, 3)] } } };
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(stacked), owner: 'acme', repo: 'app', number: 12 });
    expect(detail?.pull?.stack).toEqual({
      number: 4,
      base: 'main',
      layers: [
        { number: 11, title: 'Layer 11', url: 'https://github.com/acme/app/pull/11', state: 'merged', draft: false, head: 'layer-11' },
        { number: 12, title: 'Layer 12', url: 'https://github.com/acme/app/pull/12', state: 'open', draft: false, head: 'layer-12' },
        { number: 13, title: 'Layer 13', url: 'https://github.com/acme/app/pull/13', state: 'open', draft: false, head: 'layer-13' },
      ],
    });

    // An older GitHub Enterprise Server has no stacks: the detail still answers.
    const octokit = {
      graphql: async (query) => {
        if (query.includes('query ReferenceThreads')) return threadAnswer(pull());
        if (query.includes('PullStack')) throw new Error("Field 'stack' doesn't exist on type 'PullRequest'");
        return { repository: { issueOrPullRequest: pull() } };
      },
    };
    const withoutStacks = await fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 9 });
    expect(withoutStacks?.pull).not.toHaveProperty('stack');
    expect(withoutStacks?.pull?.additions).toBe(12);
  });

  it('marks a thread GitHub calls outdated, and never one it does not', async () => {
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([], [{
      id: 'PRRT_old', isOutdated: true, isResolved: false, viewerCanResolve: true, viewerCanUnresolve: false, viewerCanReply: true,
      comments: { nodes: [{ author, body: 'old', createdAt: '2026-10-01T09:00:00Z', url: 'c9', path: 'a.ts', line: null, originalLine: 4 }] },
    }, {
      id: 'PRRT_new', isOutdated: false, isResolved: false, viewerCanResolve: true, viewerCanUnresolve: false, viewerCanReply: true,
      comments: { nodes: [{ author, body: 'current', createdAt: '2026-10-01T09:05:00Z', url: 'c8', path: 'a.ts', line: 2, originalLine: 2 }] },
    }])), owner: 'acme', repo: 'app', number: 9 });

    expect(detail?.comments.find((comment) => comment.url === 'c9')?.thread).toEqual(expect.objectContaining({ id: 'PRRT_old', outdated: true }));
    expect(detail?.comments.find((comment) => comment.url === 'c8')?.thread).not.toHaveProperty('outdated');
  });

  it('answers an issue without waiting for the pull request thread read', async () => {
    const octokit = {
      graphql: async (query) => (query.includes('query ReferenceThreads')
        ? new Promise(() => {})
        : { repository: { issueOrPullRequest: {
          __typename: 'Issue', number: 3,
          comments: { totalCount: 1, nodes: [{ author, body: 'hi', createdAt: null, url: 'u' }] },
        } } }),
    };
    await expect(fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 3 }))
      .resolves.toMatchObject({ number: 3, pull: null, comments: [{ body: 'hi' }] });
  });

  it('keeps comments and checks when the thread read fails', async () => {
    const octokit = {
      graphql: async (query) => {
        if (query.includes('query ReferenceThreads')) throw new Error("Field 'isOutdated' doesn't exist on type 'PullRequestReviewThread'");
        return { repository: { issueOrPullRequest: pull() } };
      },
    };
    const detail = await fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 9 });
    expect(detail).toMatchObject({
      comments: [{ body: 'first', review: null }],
      pull: { checks: expect.objectContaining({ state: 'failure', total: 2, failure: 1 }) },
      threadsUnavailable: true,
    });
  });

  it('distinguishes an empty thread answer from a failed one', async () => {
    const empty = await fetchReferenceDetail({ octokit: graphqlReturning(pull([], [])), owner: 'acme', repo: 'app', number: 9 });
    expect(empty).not.toHaveProperty('threadsUnavailable');

    // The thread query answered, but the host refused the selection: the thread
    // portion is unknown rather than absent.
    const failed = await fetchReferenceDetail({
      octokit: { graphql: async (query) => {
        if (query.includes('query ReferenceThreads')) throw new Error('rate limit');
        return { repository: { issueOrPullRequest: pull() } };
      } },
      owner: 'acme', repo: 'app', number: 9,
    });
    expect(failed?.threadsUnavailable).toBe(true);
  });

  it('reads a null pull request in the thread answer as unavailable, not as no threads', async () => {
    for (const threadAnswerBody of [{ repository: { pullRequest: null } }, { repository: null }]) {
      const detail = await fetchReferenceDetail({
        octokit: { graphql: async (query) => (query.includes('query ReferenceThreads')
          ? threadAnswerBody
          : { repository: { issueOrPullRequest: pull() } }) },
        owner: 'acme', repo: 'app', number: 9,
      });
      expect(detail).toMatchObject({ comments: [{ body: 'first', review: null }], threadsUnavailable: true });
    }
  });

  it('carries submitted reviews newest first, dismissed included', async () => {
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([
      { databaseId: 21, author, body: '', state: 'APPROVED', createdAt: '2026-10-01T11:00:00Z', url: 'r2' },
      { databaseId: 22, author: null, body: '', state: 'DISMISSED', createdAt: '2026-10-01T12:00:00Z', url: 'r3' },
    ])), owner: 'acme', repo: 'app', number: 9 });

    expect(detail?.pull?.reviews).toEqual([
      { id: '22', state: 'dismissed', author: null, submittedAt: '2026-10-01T12:00:00Z' },
      { id: '21', state: 'approved', author, submittedAt: '2026-10-01T11:00:00Z' },
    ]);
    expect(detail).not.toHaveProperty('reviews');
  });

  it('reads the newest page and the host’s opinion in one query, one row per author', async () => {
    const queries = [];
    const opinion = { databaseId: 30, author: { login: 'hubot', avatarUrl: null }, body: '', state: 'CHANGES_REQUESTED', createdAt: '2026-10-01T10:00:00Z', url: 'r30' };
    const comment = { databaseId: 31, author, body: '', state: 'COMMENTED', createdAt: '2026-10-02T10:00:00Z', url: 'r31' };
    const octokit = {
      graphql: async (query) => {
        if (!String(query).includes('ReferenceReviews')) return { repository: { issueOrPullRequest: pull([]) } };
        queries.push(query);
        return { repository: { pullRequest: {
          reviews: { totalCount: 267, nodes: [comment, opinion] },
          latestOpinionatedReviews: { pageInfo: { hasNextPage: false }, nodes: [opinion] },
          latestReviews: { pageInfo: { hasNextPage: false }, nodes: [comment, opinion] },
        } } };
      },
    };
    const detail = await fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 9 });

    // One round trip whatever the review count, and a review present in both connections lands once.
    expect(queries).toHaveLength(1);
    expect(detail?.pull?.reviews).toEqual([
      { id: '31', state: 'commented', author, submittedAt: '2026-10-02T10:00:00Z' },
      { id: '30', state: 'changes_requested', author: { login: 'hubot', avatarUrl: undefined }, submittedAt: '2026-10-01T10:00:00Z' },
    ]);
    // An older opinion keeps its author's row even though a comment came after it.
    expect(detail?.pull?.reviewerStates).toEqual([
      { id: 'hubot', login: 'hubot', avatarUrl: undefined, state: 'changes_requested' },
      { id: 'octo', login: 'octo', avatarUrl: 'https://avatars/octo', state: 'commented' },
    ]);
  });

  it('keeps an approval standing through a later comment and reads a comment-only author as commented', async () => {
    const bo = { login: 'bo', avatarUrl: null };
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([
      { author, body: '', state: 'APPROVED', createdAt: '2026-10-01T10:00:00Z', url: 'r1' },
      { author, body: 'a note', state: 'COMMENTED', createdAt: '2026-10-01T11:00:00Z', url: 'r2' },
      { author: bo, body: 'another', state: 'COMMENTED', createdAt: '2026-10-01T12:00:00Z', url: 'r3' },
    ])), owner: 'acme', repo: 'app', number: 9 });

    expect(detail?.pull?.reviewerStates).toEqual([
      { id: 'octo', login: 'octo', avatarUrl: 'https://avatars/octo', state: 'approved' },
      { id: 'bo', login: 'bo', avatarUrl: undefined, state: 'commented' },
      { id: 'hubot', login: 'hubot', avatarUrl: undefined, state: 'pending' },
    ]);
  });

  it('leaves comments, checks, the body and earlier activity when the roster read fails', async () => {
    const octokit = {
      graphql: async (query) => {
        if (String(query).includes('ReferenceReviews')) throw Object.assign(new Error('secondary rate limit'), { status: 403 });
        return { repository: { issueOrPullRequest: pull([{ author, body: 'Looks right', state: 'APPROVED', createdAt: '2026-10-01T11:00:00Z', url: 'r1' }]) } };
      },
    };
    const detail = await fetchReferenceDetail({ octokit, owner: 'acme', repo: 'app', number: 9 });

    // Activity reads its reviews from the detail query, so a roster timeout keeps the approval in it.
    expect(detail?.comments.map((comment) => [comment.body, comment.review])).toEqual([['first', null], ['Looks right', 'approved']]);
    expect(detail?.pull?.checks).toMatchObject({ state: 'failure', total: 2 });
    expect(detail?.pull?.commits).toHaveLength(1);
    expect(detail?.pull).not.toHaveProperty('reviews');
    expect(detail?.pull).not.toHaveProperty('reviewerStates');
  });

  it('does not pass the first page of reviewers off as the whole roster', async () => {
    const opinion = { databaseId: 51, author, body: '', state: 'APPROVED', createdAt: '2026-10-01T10:00:00Z', url: 'r51' };
    const detail = await fetchReferenceDetail({
      octokit: graphqlReturning(pull([opinion]), { opinionated: [opinion], more: true }), owner: 'acme', repo: 'app', number: 9,
    });

    expect(detail?.pull).not.toHaveProperty('reviews');
    expect(detail?.pull).not.toHaveProperty('reviewerStates');
    expect(detail?.pull?.reviewers).toEqual([{ id: 'hubot', login: 'hubot', avatarUrl: undefined }]);
    expect(detail?.comments.map((comment) => comment.review)).toContain('approved');
  });

  it('keeps the reviews that read and calls an unreadable-only answer unknown', async () => {
    const readable = { databaseId: 41, author, body: '', state: 'APPROVED', createdAt: '2026-10-01T10:00:00Z', url: 'r41' };
    const broken = { databaseId: 42, state: 'APPROVED' };
    // The roster read parses each review on its own; Activity's page comes from the detail query.
    const withSibling = await fetchReferenceDetail({ octokit: graphqlReturning(pull([]), { nodes: [readable, broken] }), owner: 'acme', repo: 'app', number: 9 });
    expect(withSibling?.pull?.reviews).toEqual([{ id: '41', state: 'approved', author, submittedAt: '2026-10-01T10:00:00Z' }]);

    const unknown = await fetchReferenceDetail({ octokit: graphqlReturning(pull([]), { nodes: [broken] }), owner: 'acme', repo: 'app', number: 9 });
    expect(unknown?.pull).not.toHaveProperty('reviews');
    expect(unknown?.pull).not.toHaveProperty('reviewerStates');

    const empty = await fetchReferenceDetail({ octokit: graphqlReturning(pull([])), owner: 'acme', repo: 'app', number: 9 });
    expect(empty?.pull?.reviews).toEqual([]);
  });

  it('reads a review thread as its first comment with the replies under it', async () => {
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([], [{
      id: 'PRRT_two', isResolved: true, viewerCanResolve: false, viewerCanUnresolve: true, viewerCanReply: true,
      comments: { nodes: [
        { author, body: 'rename this', createdAt: '2026-10-01T09:00:00Z', url: 'c1', path: 'src/a.ts', line: 3, originalLine: 3 },
        { author: null, body: 'done', createdAt: '2026-10-01T10:00:00Z', url: 'c2', path: 'src/a.ts', line: 3, originalLine: 3 },
      ] },
    }])), owner: 'acme', repo: 'app', number: 9 });
    const opener = detail?.comments.find((comment) => comment.url === 'c1');
    expect(opener?.thread).toEqual({
      id: 'PRRT_two',
      resolved: true,
      // A resolved thread is reopened, so that is the permission that counts.
      canResolve: true,
      canReply: true,
      replies: [{ author: null, body: 'done', createdAt: '2026-10-01T10:00:00Z', url: 'c2', path: 'src/a.ts', line: 3, review: 'commented' }],
    });
    expect(detail?.comments.some((comment) => comment.url === 'c2')).toBe(false);
    // A review comment is no conversation comment: no id, and nothing these routes may do with it.
    expect(opener).not.toHaveProperty('id');
    expect(opener).not.toHaveProperty('canUpdate');
    expect(opener).not.toHaveProperty('canDelete');
  });

  it('carries the lines a review comment sits on, read from the end of its hunk', async () => {
    const diffHunk = '@@ -10,4 +10,5 @@ export function run() {\n   const a = 1;\n-  const b = 2;\n+  const b = 3;\n+  const c = 4;\n   return a;';
    const detail = await fetchReferenceDetail({ octokit: graphqlReturning(pull([], [{
      id: 'PRRT_three', isResolved: false, viewerCanResolve: true, viewerCanUnresolve: false, viewerCanReply: true,
      comments: { nodes: [
        { author, body: '```suggestion\n  const c = 5;\n```', createdAt: '2026-10-01T09:00:00Z', url: 'c1', path: 'src/a.ts', line: 13, originalLine: 13, startLine: 12, originalStartLine: 12, diffHunk },
      ] },
    }])), owner: 'acme', repo: 'app', number: 9 });
    expect(detail?.comments.find((comment) => comment.url === 'c1')?.excerpt).toEqual({ startLine: 12, lines: ['  const c = 4;', '  return a;'] });
  });

  it('leaves the excerpt out where the hunk does not cover the comment', () => {
    const base = { line: 5, originalLine: 5, startLine: null, originalStartLine: null };
    expect(reviewCommentExcerpt({ ...base, diffHunk: null })).toBeUndefined();
    expect(reviewCommentExcerpt({ ...base, startLine: 1, diffHunk: '@@ -1 +1 @@\n+only' })).toBeUndefined();
    expect(reviewCommentExcerpt({ ...base, diffHunk: 'not a hunk' })).toBeUndefined();
    // An outdated comment reads its original range.
    expect(reviewCommentExcerpt({ line: null, originalLine: 2, startLine: null, originalStartLine: null, diffHunk: '@@ -1,2 +1,2 @@\n one\n+two' }))
      .toEqual({ startLine: 2, lines: ['two'] });
  });

  it('answers null for a missing number', async () => {
    expect(await fetchReferenceDetail({ octokit: graphqlReturning(null), owner: 'acme', repo: 'app', number: 9 })).toBeNull();
  });
});

describe('discussions', () => {
  const author = { login: 'octo', avatarUrl: 'https://avatars/octo' };
  const comment = (id, overrides = {}) => ({
    id, author, body: `comment ${id}`, createdAt: '2026-10-01T10:00:00Z', url: `u-${id}`,
    isAnswer: false, viewerCanMarkAsAnswer: true, viewerCanUnmarkAsAnswer: false,
    viewerCanUpdate: false, viewerCanDelete: false, replies: { nodes: [] }, ...overrides,
  });
  const discussion = (overrides = {}) => ({
    number: 5, locked: false, viewerCanUpdate: false, viewerCanClose: true, viewerCanReopen: true,
    category: { isAnswerable: true },
    comments: { totalCount: 2, nodes: [
      comment('DC_1', { isAnswer: true, viewerCanMarkAsAnswer: false, viewerCanUnmarkAsAnswer: true, viewerCanUpdate: true, viewerCanDelete: true, replies: { nodes: [{ id: 'DC_1r', viewerCanUpdate: false, viewerCanDelete: false, author: null, body: 'thanks', createdAt: null, url: 'r1' }] } }),
      comment('DC_2'),
    ] },
    ...overrides,
  });
  const graphqlReturning = (value) => ({ graphql: async () => ({ repository: { discussion: value } }) });

  it('reads each comment as a thread of its replies, with whether it is the answer and may be changed', async () => {
    const detail = await fetchDiscussionDetail({ octokit: graphqlReturning(discussion()), owner: 'acme', repo: 'app', number: 5 });
    expect(detail).toEqual({
      number: 5,
      viewerCanUpdate: false,
      comments: [
        {
          author, body: 'comment DC_1', createdAt: '2026-10-01T10:00:00Z', url: 'u-DC_1', path: null, line: null, review: null,
          id: 'DC_1', canUpdate: true, canDelete: true,
          thread: { id: 'DC_1', resolved: false, canResolve: false, canReply: true, replies: [
            {
              author: null, body: 'thanks', createdAt: null, url: 'r1', path: null, line: null, review: null,
              id: 'DC_1r', canUpdate: false, canDelete: false,
            },
          ] },
          answer: { chosen: true, canChange: true },
        },
        {
          author, body: 'comment DC_2', createdAt: '2026-10-01T10:00:00Z', url: 'u-DC_2', path: null, line: null, review: null,
          id: 'DC_2', canUpdate: false, canDelete: false,
          thread: { id: 'DC_2', resolved: false, canResolve: false, canReply: true, replies: [] },
          answer: { chosen: false, canChange: true },
        },
      ],
      commentTotal: 2,
      pull: null,
      discussion: { canComment: true, canClose: true, canReopen: true },
    });
  });

  it('takes no answers outside a Q&A category and no comments on a locked one from who may not update it', async () => {
    const detail = await fetchDiscussionDetail({
      octokit: graphqlReturning(discussion({ locked: true, category: { isAnswerable: false } })), owner: 'acme', repo: 'app', number: 5,
    });
    expect(detail.comments.every((entry) => entry.answer === undefined && entry.thread.canReply === false)).toBe(true);
    expect(detail.discussion.canComment).toBe(false);
    await expect(fetchDiscussionDetail({ octokit: graphqlReturning(null), owner: 'acme', repo: 'app', number: 5 })).resolves.toBeNull();
  });

  it('lists discussions with the discussion search, and looks a number up as a discussion', async () => {
    const queries = [];
    const node = { __typename: 'Discussion', ...common(5), closed: false, stateReason: null, isAnswered: null, locked: false, upvoteCount: 0,
      category: { name: 'Ideas', emojiHTML: '<div>💡</div>', isAnswerable: false } };
    const octokit = {
      graphql: async (query, variables) => {
        queries.push({ query, variables });
        if (query.includes('ReferenceLookup')) return { a0: { discussion: node }, a1: { discussion: null } };
        return { search: { discussionCount: 41, pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [node] } };
      },
    };
    const page = await searchGitHubReferences({ octokit, repos, kind: 'discussion', state: 'open', people: 'any', text: '', cursor: null });
    expect(page).toMatchObject({ cursor: 'c1', hasMore: true, total: 41 });
    expect(page.items.map((item) => [item.kind, item.number])).toEqual([['discussion', 5]]);
    expect(queries[0].query).toContain('type: DISCUSSION');
    expect(queries[0].query).not.toContain('IssueReference');

    const lookup = await searchGitHubReferences({ octokit, repos, kind: 'discussion', state: 'open', people: 'any', text: '#5', cursor: null });
    expect(lookup.items.map((item) => item.number)).toEqual([5]);
    expect(queries[1].query).toContain('discussion(number: $number)');
    expect(queries[1].query).not.toContain('issueOrPullRequest');
  });
});
