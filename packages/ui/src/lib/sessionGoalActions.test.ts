import { beforeEach, describe, expect, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Metadata } from '@/lib/opencode/model';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';
import { switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { ChildStoreManager } from '@/sync/child-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { setActionRefs } from '@/sync/session-actions';
import { getSessionGoal } from '@/lib/sessionGoalMetadata';

const environment = directoryEnvironment({ lastDirectory: '/repo', fakeTimers: false });
const recordSchema = z.record(z.string(), z.json());

const goal = (fields: Metadata): Metadata => ({
  id: 'goal-1', objective: '', objectiveFile: true, status: 'active', statusReason: '', tokenBudget: null,
  tokensUsed: 4000, turnsUsed: 2, blockedStreak: 0, createdAt: 1, updatedAt: 1, ...fields,
});
const storedGoal = () => recordSchema.parse(recordSchema.parse(stored.openchamber).goal);
let stored: Metadata = {};
let objectiveServer: 'checks the goal' | 'ignores the goal id' | 'fails' = 'checks the goal';
let afterObjectiveWrite = () => {};
let afterRead = () => {};
const objectivePuts: Metadata[] = [];
const landedWrites: Array<{ route: 'conditional' | 'plain'; patch: Metadata }> = [];

environment.respond(async (url, init) => {
  const body = init?.body ? recordSchema.parse(JSON.parse(String(init.body))) : {};
  if (url.pathname === '/api/session/ses_goal') {
    const session = {
      id: 'ses_goal', projectID: 'p', title: 'Goal', location: { directory: '/repo' }, metadata: stored,
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    };
    afterRead();
    return Response.json({ data: session });
  }
  if (url.pathname === '/api/goals/objective/ses_goal' && init?.method === 'PUT') {
    objectivePuts.push(body);
    if (objectiveServer === 'fails') return Response.json({ error: 'write failed' }, { status: 500 });
    const checked = objectiveServer === 'checks the goal' && body.goalId !== undefined;
    if (checked && (storedGoal().id !== body.goalId || storedGoal().status === 'complete')) return Response.json({ error: 'goal changed' }, { status: 409 });
    afterObjectiveWrite();
    return Response.json(checked ? { ok: true, goalId: body.goalId } : { ok: true });
  }
  if (url.pathname === '/api/openchamber/sessions/ses_goal/metadata/compare-and-set') {
    if (!isDeepStrictEqual(body.expected, stored)) return Response.json({ metadata: stored, conflict: true });
    landedWrites.push({ route: 'conditional', patch: recordSchema.parse(body.patch) });
    return Response.json({ metadata: stored, conflict: false });
  }
  if (url.pathname === '/api/openchamber/sessions/ses_goal/metadata') {
    landedWrites.push({ route: 'plain', patch: recordSchema.parse(body.patch) });
    return Response.json({ metadata: stored });
  }
  throw new Error(`Unexpected request: ${url}`);
});

const { opencodeClient } = await import('@/lib/opencode/client');
const { setSessionGoal } = await import('./sessionGoalActions');

const dialogGoal = getSessionGoal({ metadata: { openchamber: { goal: goal({}) } } });
const saveEdit = () => setSessionGoal('ses_goal', '/repo', { objective: 'Edited objective', tokenBudget: 50_000 }, dialogGoal);
let testRuntime = 0;

beforeEach(async () => {
  switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: `goal-actions-${++testRuntime}` });
  opencodeClient.reconnectToRuntimeBaseUrl();
  await environment.settle();
  const childStores = new ChildStoreManager();
  setSyncRefs(opencodeClient.getSdkClient(), childStores, '/repo', () => undefined);
  setActionRefs(childStores, () => '/repo');
  stored = { openchamber: { goal: goal({}) } };
  objectiveServer = 'checks the goal';
  afterObjectiveWrite = afterRead = () => {};
  objectivePuts.length = landedWrites.length = 0;
});

describe('setSessionGoal editing an existing goal', () => {
  for (const [server, route, objectiveFields] of [
    ['checks the goal', 'conditional', {}],
    ['ignores the goal id', 'plain', {}],
    ['fails', 'plain', { objective: 'Edited objective', objectiveFile: false }],
  ] as const) {
    test(`edits the goal the dialog showed, keeping its accounting, when the objective write ${server}`, async () => {
      objectiveServer = server;

      await saveEdit();

      expect(objectivePuts).toEqual([{ content: 'Edited objective', goalId: 'goal-1' }]);
      expect(landedWrites.map((write) => write.route)).toEqual([route]);
      const edited = recordSchema.parse(recordSchema.parse(landedWrites[0]?.patch.openchamber).goal);
      expect(edited).toEqual({ ...objectiveFields, tokenBudget: 50_000, statusReason: 'resumed', updatedAt: edited.updatedAt });
      expect(z.number().parse(edited.updatedAt)).toBeGreaterThan(1);
    });
  }

  const completed = goal({ status: 'complete', statusReason: 'verified by audit', updatedAt: 2 });
  const replaced = goal({ id: 'goal-2', tokensUsed: 0, turnsUsed: 0, createdAt: 2, updatedAt: 2 });
  for (const [change, current] of [['completed', completed], ['replaced by another client', replaced]] as const) {
    const apply = () => { stored = { openchamber: { goal: current } }; };
    for (const [moment, arrange] of [
      ['before the save', apply],
      ['after its objective write', () => { afterObjectiveWrite = apply; }],
      ['between its read and its write', () => { afterRead = () => { afterRead = () => {}; apply(); }; }],
    ] as const) {
      test(`refuses the edit of a goal ${change} ${moment}`, async () => {
        arrange();

        await expect(saveEdit()).rejects.toThrow('Goal changed before the edit was saved');

        expect(landedWrites).toEqual([]);
      });
    }
  }
});
