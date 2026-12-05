import { describe, expect, test } from 'bun:test';
import { keyOnUpstreamOf, overviewOnUpstreamOf, projectOverviewBody, worktreeResultOnUpstreamOf } from './gitUpstreamPaths';

const MACHINE = 'f0f00f5875a1';
const key = `/nodes/${MACHINE}/home/me/app`;

describe('git answers of another machine', () => {
  test("a machine's repository overview comes back in keys, and the request names the machine's own paths", () => {
    expect(JSON.parse(projectOverviewBody('root', [key, `/nodes/${MACHINE}/home/me/tool`]))).toEqual({ directories: ['/home/me/app', '/home/me/tool'], fields: ['root'] });
    expect(JSON.parse(projectOverviewBody('worktrees', ['/Users/me/app']))).toEqual({ directories: ['/Users/me/app'] });
    expect(overviewOnUpstreamOf(key, {
      directory: '/home/me/app',
      root: '/home/me/app',
      worktrees: [{ head: 'abc', name: 'fix', branch: 'fix', path: '/home/me/.wt/app-fix' }],
    })).toEqual({
      directory: key,
      root: key,
      worktrees: [{ head: 'abc', name: 'fix', branch: 'fix', path: `/nodes/${MACHINE}/home/me/.wt/app-fix` }],
    });
  });

  test("a worktree the machine made, and a top-level folder it reports, become keys of that machine; this computer's stay as they are", () => {
    expect(worktreeResultOnUpstreamOf(key, { path: '/home/me/.wt/app-fix', branch: 'fix' })).toEqual({ path: `/nodes/${MACHINE}/home/me/.wt/app-fix`, branch: 'fix' });
    expect(keyOnUpstreamOf(key, 'C:/work/app')).toBe(`/nodes/${MACHINE}/C:/work/app`);
    expect(keyOnUpstreamOf('/Users/me/app', '/Users/me/app')).toBe('/Users/me/app');
  });
});
