import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { isSessionDirectoryAdmitted, resolveAdmittedLineageDirectory } from './session-admission-rule';

const session = (id: string, directory: string, parentID?: string): Session => ({
  id,
  parentID,
  projectID: 'project',
  directory,
  title: id,
  cost: 0,
  tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
});

describe('resolveAdmittedLineageDirectory', () => {
  const records = new Map([
    ['root', session('root', '/repo')],
    ['worker', session('worker', '/removed/worktree', 'root')],
    ['nested', session('nested', '/elsewhere', 'worker')],
    ['outside', session('outside', '/elsewhere')],
  ]);
  const isAdmitted = (directory: string | null) => directory === '/repo';

  test("reads a session in an admitted folder through its own", () => {
    expect(resolveAdmittedLineageDirectory('root', records, isAdmitted)).toBe('/repo');
  });

  test("reads a subsession in an unknown folder through its nearest admitted ancestor's", () => {
    expect(resolveAdmittedLineageDirectory('worker', records, isAdmitted)).toBe('/repo');
    expect(resolveAdmittedLineageDirectory('nested', records, isAdmitted)).toBe('/repo');
  });

  test('admits nothing for a root session or an unknown one', () => {
    expect(resolveAdmittedLineageDirectory('outside', records, isAdmitted)).toBeNull();
    expect(resolveAdmittedLineageDirectory('missing', records, isAdmitted)).toBeNull();
  });
});

describe('isSessionDirectoryAdmitted', () => {
  test("a folder of another server is admitted by that server, a host folder only by a registered project", () => {
    expect(isSessionDirectoryAdmitted('/nodes/f0f00f5875a1/home/exedev/mh-proj', [], new Map())).toBe(true);
    expect(isSessionDirectoryAdmitted('/spaces/a1b2c3d4e5f6/repo', [], new Map())).toBe(true);
    expect(isSessionDirectoryAdmitted('/nodes/not-a-machine/repo', [], new Map())).toBe(false);
    expect(isSessionDirectoryAdmitted('/Users/me/elsewhere', [], new Map())).toBe(false);
  });
});
