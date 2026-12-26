import { expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { withMultiRunMembership } from './identity';
import { joinRunLists, readRunList } from './useMultiRuns';

const tokens = { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } };
const session = (id: string, extra: Partial<Session> = {}): Session => ({
  id, projectID: 'project', directory: '/repo', title: id, cost: 0, tokens, time: { created: 1, updated: 1 }, ...extra,
});
const lane = (id: string, extra: Partial<Session> = {}) => session(id, { metadata: withMultiRunMembership({}, {
  version: 1, sessionID: id, group: { kind: 'id', id: '9f512893-6e63-4e49-a534-5de733ca103e' },
  groupSlug: 'fix-auth', role: 'run', providerID: 'test', modelID: 'test',
}), ...extra });
const members = (joined: ReturnType<typeof joinRunLists>) => [...joined.index.runs.values()].flatMap((run) => [...run.memberIds]).sort();

test('a run takes the spend a step deferred, and the live record over both', () => {
  const [a, b] = [lane('ses_a'), lane('ses_b')];
  const deferred = new Map([
    ['ses_a', { runtimeKey: 'r', base: a, updated: 9, cost: 5, tokens }],
    ['ses_b', { runtimeKey: 'r', base: b, updated: 9, cost: 5, tokens }],
  ]);
  const joined = joinRunLists(readRunList([a, b, session('ses_other')]), readRunList([lane('ses_b', { cost: 7 })]), deferred);
  expect(joined.sessionById.get('ses_a')?.cost).toBe(5);
  expect(joined.sessionById.get('ses_b')?.cost).toBe(7);
  expect(joined.sessionById.get('ses_other')?.cost).toBe(0);
  expect([...joined.index.runs.values()][0]?.lastActivity).toBe(9);
});

test('a lane only a mounted folder holds joins the run, and one archived there leaves it', () => {
  const listed = readRunList([lane('ses_a'), lane('ses_b')]);
  expect(members(joinRunLists(listed, readRunList([lane('ses_c')]), new Map()))).toEqual(['ses_a', 'ses_b', 'ses_c']);
  const archived = readRunList([lane('ses_b', { time: { created: 1, updated: 2, archived: 2 } }), lane('ses_c')]);
  expect(members(joinRunLists(listed, archived, new Map()))).toEqual(['ses_a', 'ses_c']);
});
