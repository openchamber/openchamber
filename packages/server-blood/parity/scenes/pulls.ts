// Pull requests that wait for their merge: one merges, one fails its checks, one stops waiting.
// Both servers start from the same checkout binding and hear about the outcome over the notification
// stream, web push and APNs.
import { createHash } from 'node:crypto';
import { mkdirSync, statSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import type { Json } from '../model.ts';
import type { Answer, Scene, Step } from '../scenes.ts';
import { identity, subscriber, vapidKeys } from '../unseal.ts';

const PROJECT = '/p/project';
const OWNER = 'acme';
const REPO = 'shed';
const REMOTE_URL = `https://github.com/${OWNER}/${REPO}.git`;
const SHA = '1111111111111111111111111111111111111111';
const BASE = 'main';
const HEAD_BRANCH = 'feature';
const USER_ID = 7;
const USER_LOGIN = 'octo';
const REPO_ID = `repo_${'p'.repeat(43)}`;
const ACCOUNT_ID = `occred:v1:github:00000000-0000-4000-8000-00000000000${USER_ID}:r1`;
const ID_NAME = createHash('sha256').update(`${PROJECT}/.git`).digest('base64url');
const FP = createHash('sha256').update(REMOTE_URL).digest('base64url');
const CONFIG_REVISION = createHash('sha256')
  .update(`repository-config-v2\0${REPO_ID}\0${JSON.stringify([{ name: 'origin', fetch: FP, push: FP }])}`)
  .digest('base64url');

const GIT_CONFIG = `[core]
\trepositoryformatversion = 0
\tfilemode = true
\tbare = false
\tlogallrefupdates = true
[remote "origin"]
\turl = ${REMOTE_URL}
\tfetch = +refs/heads/*:refs/remotes/origin/*
`;

// The repository identity is stored with the inode and birth time of each server's own .git folder.
// Both servers name the same repository, so the request bodies below can carry a fixed repositoryId.
// Start the stand with --seed=scenes/pulls.ts: a server looks for the repository only when it starts.
export const seed = (dir: string) => {
  const gitDir = path.join(dir, 'project', '.git');
  mkdirSync(path.join(gitDir, 'refs', 'heads'), { recursive: true });
  mkdirSync(path.join(gitDir, 'refs', 'tags'), { recursive: true });
  mkdirSync(path.join(gitDir, 'objects', 'info'), { recursive: true });
  writeFileSync(path.join(gitDir, 'HEAD'), 'ref: refs/heads/main\n', { mode: 0o600 });
  writeFileSync(path.join(gitDir, 'config'), GIT_CONFIG, { mode: 0o600 });
  writeFileSync(path.join(gitDir, 'objects', 'info', 'packs'), '', { mode: 0o600 });
  const info = statSync(gitDir);
  const identities = path.join(dir, 'data', 'repository-identities');
  mkdirSync(identities, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(identities, `${ID_NAME}.json`),
    `${JSON.stringify({ version: 1, ino: String(info.ino), birthtimeMs: info.birthtimeMs, repositoryId: REPO_ID })}\n`, { mode: 0o600 });
};

const point = { displayUrl: REMOTE_URL, fingerprint: FP };
const authFile: Json = {
  version: 2,
  activeCredentialId: ACCOUNT_ID,
  credentials: [{
    credentialId: ACCOUNT_ID, revision: 1, providerUserId: `github.com#${USER_ID}`,
    accessToken: 'invented-parity-github-token', scope: 'repo', tokenType: 'bearer', createdAt: 1700000000000,
    user: { id: USER_ID, login: USER_LOGIN }, source: 'oauth', status: 'valid',
  }],
};
const bindingFile: Json = {
  version: 2,
  repositories: {
    [REPO_ID]: {
      revision: 1,
      binding: {
        repositoryId: REPO_ID, revision: 1, state: 'bound', configRevision: CONFIG_REVISION,
        providers: [{
          provider: 'github', instance: 'github.com', accountId: ACCOUNT_ID, primaryRemote: 'origin',
          readiness: 'ready', endpoint: point, repository: { owner: OWNER, name: REPO },
        }],
        remotes: [{ name: 'origin', fetch: point, push: point, mode: 'system', readiness: 'ready' }],
        auxiliary: [],
      },
    },
  },
};
const project = { id: `path_${Buffer.from(PROJECT).toString('base64url')}`, path: PROJECT, label: 'Lab', addedAt: 1700000000000 };
const quiet = {
  sessionRecapEnabled: false, sessionSuggestionEnabled: false, sessionWorkEnabled: false,
  nativeNotificationsEnabled: true, notifyOnPullRequests: true, notificationMode: 'hidden-only', locale: 'en',
};
const settings = (more: Record<string, Json> = {}): Json => ({
  projects: [project], activeProjectId: project.id, lastDirectory: PROJECT, vapidKeys, ...quiet, ...more,
});
const preferences = (more: Record<string, Json> = {}): Json => ({
  version: 1,
  fields: Object.fromEntries(Object.entries({ ...quiet, ...more }).map(([key, value]) => [
    key, { value, updatedAt: 1700000000000 },
  ])),
});
const gitFiles: Record<string, Json> = {
  'project/.git/HEAD': 'ref: refs/heads/main\n',
  'project/.git/config': GIT_CONFIG,
  'project/.git/objects/info/packs': '',
};

const pushWorld: Record<string, Answer> = {
  'POST https://push.example.com/one': { status: 201, text: '' },
  'POST https://push2.example.com/two': { status: 201, text: '' },
  'POST https://fcm.googleapis.com/fcm/send/three': { status: 201, text: '' },
  'POST https://api.openchamber.dev/v1/push/register-token': { json: { ok: true } },
  'POST https://api.openchamber.dev/v1/push/unregister-token': { json: { ok: true } },
  'POST https://api.openchamber.dev/v1/push/send': { json: { results: [{ token: 'aa01', ok: true }, { token: 'aa02', ok: true }] } },
  'POST https://api.openchamber.dev/v1/push/clear': { json: { results: [] } },
  'POST https://relay.example.com/*': { json: { results: [{ token: 'aa01', ok: true }] } },
  'POST https://api.push.apple.com/*': { status: 200, text: '' },
  'POST https://api.sandbox.push.apple.com/*': { status: 200, text: '' },
};

const post = (target: string, body: Json, method = 'POST'): Step => ({ method, target, body });
const browser = (): Step => post('/api/push/subscribe', { endpoint: 'https://push.example.com/one', keys: subscriber });
const phone = (): Step => post('/api/push/apns-token', { token: 'aa01', platform: 'ios', environment: 'production' });
const away = (): Step => post('/api/push/visibility', { visible: false, clientId: 'window', platform: 'web' });

const repoMeta: Json = {
  id: 99, name: REPO, full_name: `${OWNER}/${REPO}`, fork: false,
  owner: { login: OWNER }, html_url: `https://github.com/${OWNER}/${REPO}`, default_branch: BASE,
};
const restPull = (number: number): Json => ({
  number, node_id: `PR_${number}`, title: 'Tidy the shed', state: 'open', draft: false, merged: false,
  html_url: `https://github.com/${OWNER}/${REPO}/pull/${number}`,
  user: { id: USER_ID, login: USER_LOGIN, avatar_url: null },
  head: {
    ref: HEAD_BRANCH, sha: SHA, label: `${OWNER}:${HEAD_BRANCH}`,
    repo: {
      name: REPO, full_name: `${OWNER}/${REPO}`, html_url: `https://github.com/${OWNER}/${REPO}`,
      clone_url: `${REMOTE_URL}`, ssh_url: `git@github.com:${OWNER}/${REPO}.git`, owner: { login: OWNER },
    },
  },
  base: {
    ref: BASE, sha: SHA, label: `${OWNER}:${BASE}`,
    repo: { name: REPO, full_name: `${OWNER}/${REPO}`, html_url: `https://github.com/${OWNER}/${REPO}`, owner: { login: OWNER } },
  },
});

const checkRun = (conclusion: 'SUCCESS' | 'FAILURE'): Json => ({
  __typename: 'CheckRun', databaseId: 1, name: 'ci', status: 'COMPLETED', conclusion, startedAt: null,
  checkSuite: { app: { databaseId: 2 } },
});
const pullNode = (number: number, state: 'OPEN' | 'MERGED' | 'CLOSED',
  { waiting, checks }: { waiting: 'none' | 'queued' | 'auto'; checks: 'success' | 'failure' }): Json => ({
  id: `PR_${number}`, number, title: 'Tidy the shed', state, isDraft: false,
  mergeable: state === 'OPEN' ? 'MERGEABLE' : 'UNKNOWN',
  mergeStateStatus: state === 'OPEN' ? (waiting === 'none' ? 'CLEAN' : 'BLOCKED') : 'CLEAN',
  isInMergeQueue: waiting === 'queued',
  mergeQueueEntry: waiting === 'queued' ? { state: 'QUEUED', position: 1 } : null,
  autoMergeRequest: waiting === 'auto' ? { enabledAt: '2026-01-01T00:00:00Z', mergeMethod: 'SQUASH' } : null,
  headRefOid: SHA, headRefName: HEAD_BRANCH, headRepository: { nameWithOwner: `${OWNER}/${REPO}` },
  baseRefName: BASE,
  comments: { totalCount: 0 }, reviews: { totalCount: 0 },
  commits: { nodes: [{ commit: {
    oid: SHA,
    statusCheckRollup: {
      contexts: {
        totalCount: state === 'OPEN' ? 1 : 0,
        nodes: state === 'OPEN' ? [checkRun(checks === 'failure' ? 'FAILURE' : 'SUCCESS')] : [],
      },
    },
  } }] },
});
const followAnswer = (node: Json): Answer => ({
  json: {
    data: {
      a0: { pullRequest: node },
      viewer: { databaseId: USER_ID },
      repository: { nameWithOwner: `${OWNER}/${REPO}`, pullRequest: node },
    },
  },
});
const waitingQuery: Answer = {
  json: {
    data: {
      repository: {
        mergeQueue: null,
        pullRequest: {
          id: 'PR_1', state: 'OPEN', headRefOid: SHA, mergeable: 'MERGEABLE', mergeStateStatus: 'BLOCKED',
          isInMergeQueue: false, autoMergeRequest: null,
        },
      },
    },
  },
};
const enableAutoMerge: Answer = {
  json: {
    data: {
      enablePullRequestAutoMerge: {
        pullRequest: { isInMergeQueue: false, autoMergeRequest: { enabledAt: '2026-01-01T00:00:00Z' } },
      },
    },
  },
};
const githubWorld = (number: number, graphql: Answer | Answer[]): Record<string, Answer | Answer[]> => ({
  ...pushWorld,
  [`GET https://api.github.com/repos/${OWNER}/${REPO}`]: { json: repoMeta },
  [`GET https://api.github.com/repos/${OWNER}/${REPO}/pulls/${number}`]: { json: restPull(number) },
  [`PUT https://api.github.com/repos/${OWNER}/${REPO}/pulls/${number}/merge-async`]: {
    status: 405, json: { message: 'Pull request is not ready to merge' },
  },
  'POST https://api.github.com/graphql': graphql,
});
const mergeBody = (number: number, key: string): Json => ({
  directory: PROJECT,
  repositoryId: REPO_ID,
  provider: 'github',
  instance: 'github.com',
  accountId: ACCOUNT_ID,
  primaryRemote: 'origin',
  bindingRevision: 1,
  idempotencyKey: key,
  target: {
    project: { owner: OWNER, name: REPO }, number, head: HEAD_BRANCH, base: BASE, headSha: SHA,
  },
  method: 'squash',
});
// How the merge itself is asked for and kept belongs to source control. Here only the notice counts.
const skip = '^\\w+ https://api.github.com/|^(session-|unread|relay-identity|settings|preferences|remote-clients|source-control-|scm-github-|github-merge-|tracked-items)';

const scene = (name: string, number: number, terminal: 'merged' | 'checks-failed' | 'removed'): Scene => {
  const initial = pullNode(number, 'OPEN', { waiting: 'auto', checks: 'success' });
  const final = terminal === 'merged' ? pullNode(number, 'MERGED', { waiting: 'none', checks: 'success' })
    : terminal === 'checks-failed' ? pullNode(number, 'OPEN', { waiting: 'auto', checks: 'failure' })
      : pullNode(number, 'OPEN', { waiting: 'none', checks: 'success' });
  const steps: Step[] = [
    away(),
    browser(),
    phone(),
    { target: `/api/source-control/repository-context?directory=${encodeURIComponent(PROJECT)}` },
    { method: 'POST', target: '/api/source-control/github/pr/merge', body: mergeBody(number, `parity-pull-${number}-merge`), settle: 2500 },
    { target: '', world: githubWorld(number, followAnswer(final)), settle: 66000 },
  ];
  if (terminal !== 'merged') {
    // Stop following after the notice, so the next scene starts with no waiting merge.
    steps.push({
      method: 'POST', target: '/api/source-control/github/pr/merge', body: mergeBody(number, `parity-pull-${number}-done`),
      world: {
        ...githubWorld(number, followAnswer(final)),
        [`PUT https://api.github.com/repos/${OWNER}/${REPO}/pulls/${number}/merge-async`]: { json: { status: 'merged' } },
      },
      settle: 2500,
    });
  }
  steps.push({ target: '', settle: 1500 });
  return {
    name,
    listen: true,
    skip,
    files: {
      'data/settings.json': settings(),
      'data/preferences.json': preferences(),
      'data/relay-identity.json': identity as unknown as Json,
      'data/github-auth.json': authFile,
      'data/source-control-bindings.json': bindingFile,
      ...gitFiles,
    },
    world: githubWorld(number, [waitingQuery, enableAutoMerge, followAnswer(initial)]),
    steps,
  };
};

export default [
  scene('pull request merges', 17, 'merged'),
  scene('pull request checks fail', 18, 'checks-failed'),
  scene('pull request leaves the queue', 19, 'removed'),
];
