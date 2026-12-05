import { describe, expect, test } from 'bun:test';
import { keyOnUpstreamOf, worktreeResultOnUpstreamOf } from './gitUpstreamPaths';

const MACHINE = 'f0f00f5875a1';
const key = `/nodes/${MACHINE}/home/me/app`;

describe('git answers of another machine', () => {
  test("a worktree the machine made, and a top-level folder it reports, become keys of that machine; this computer's stay as they are", () => {
    expect(worktreeResultOnUpstreamOf(key, { path: '/home/me/.wt/app-fix', branch: 'fix' })).toEqual({ path: `/nodes/${MACHINE}/home/me/.wt/app-fix`, branch: 'fix' });
    expect(keyOnUpstreamOf(key, 'C:/work/app')).toBe(`/nodes/${MACHINE}/C:/work/app`);
    expect(keyOnUpstreamOf('/Users/me/app', '/Users/me/app')).toBe('/Users/me/app');
  });
});
