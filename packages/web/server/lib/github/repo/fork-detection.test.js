import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'bun:test';

const { resolveRepoNetwork } = await import('./fork-detection.js');

// The network starts from the remote the real git binary reads, so each case
// builds a checkout; GitHub's answer for the remote's repository is faked.

const tempDirs = [];

const createCheckout = (remoteUrl) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'oc-network-test-'));
  tempDirs.push(dir);
  execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: dir, stdio: 'ignore' });
  execFileSync('git', ['remote', 'add', 'origin', remoteUrl], { cwd: dir, stdio: 'ignore' });
  return dir;
};

const octokitAnswering = (data) => ({ rest: { repos: { get: async () => ({ data }) } } });

afterEach(() => {
  for (const dir of tempDirs.splice(0)) {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

describe('resolveRepoNetwork', () => {
  test('names a renamed repository the way GitHub does, and keeps the name its remote uses', async () => {
    const dir = createCheckout('git@github.com:octocat/hello.git');
    const octokit = octokitAnswering({
      owner: { login: 'octocat' }, name: 'hello-world', html_url: 'https://github.com/octocat/hello-world', fork: false,
    });

    expect(await resolveRepoNetwork(octokit, dir, 'origin', { strictErrors: true })).toEqual([{
      owner: 'octocat',
      repo: 'hello-world',
      host: 'github.com',
      url: 'https://github.com/octocat/hello-world',
      source: 'origin',
      renamedFrom: { owner: 'octocat', repo: 'hello' },
    }]);
  });

  test('keeps the upstream of a renamed fork', async () => {
    const dir = createCheckout('git@github.com:fork-owner/hello.git');
    const octokit = octokitAnswering({
      owner: { login: 'fork-owner' }, name: 'hello-fork', html_url: 'https://github.com/fork-owner/hello-fork', fork: true,
      parent: { owner: { login: 'octocat' }, name: 'hello', html_url: 'https://github.com/octocat/hello' },
    });

    const network = await resolveRepoNetwork(octokit, dir, 'origin', { strictErrors: true });
    expect(network?.map(({ owner, repo, source, renamedFrom }) => ({ owner, repo, source, renamedFrom }))).toEqual([
      { owner: 'fork-owner', repo: 'hello-fork', source: 'origin', renamedFrom: { owner: 'fork-owner', repo: 'hello' } },
      { owner: 'octocat', repo: 'hello', source: 'upstream', renamedFrom: undefined },
    ]);
  });

  test('has no network for a repository that is neither a fork nor renamed', async () => {
    const dir = createCheckout('git@github.com:octocat/hello.git');

    expect(await resolveRepoNetwork(octokitAnswering({ owner: { login: 'octocat' }, name: 'hello', fork: false }), dir, 'origin', { strictErrors: true })).toBeNull();
    // GitHub matches names in any case, so a remote spelled differently names the same repository.
    expect(await resolveRepoNetwork(octokitAnswering({ owner: { login: 'Octocat' }, name: 'Hello', fork: false }), dir, 'origin', { strictErrors: true })).toBeNull();
  });
});
