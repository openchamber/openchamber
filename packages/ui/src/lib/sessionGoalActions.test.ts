import { beforeEach, describe, expect, spyOn, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Metadata } from '@/lib/opencode/model';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';
import { captureRuntimeInstance, getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { ChildStoreManager } from '@/sync/child-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { setActionRefs } from '@/sync/session-actions';
import { getSessionGoal } from '@/lib/sessionGoalMetadata';
import { clearRuntimeAuthCredentialProvider, setRuntimeAuthCredentialProvider } from '@/lib/runtime-auth';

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
let distill: { asked: () => void; answer: Promise<void> } | null = null;
let metadataFails = false;

environment.respond(async (url, init) => {
  const body = init?.body ? recordSchema.parse(JSON.parse(String(init.body))) : {};
  if (url.pathname === '/api/small-model/generate' && distill) {
    distill.asked();
    await distill.answer;
    return Response.json({ text: 'Distilled objective' });
  }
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
    if (metadataFails) return Response.json({ error: 'metadata write failed' }, { status: 500 });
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
const { toast } = await import('@/components/ui');
const { clearSessionGoal, setSessionGoal } = await import('./sessionGoalActions');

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
  metadataFails = false;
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

// A long objective is distilled by the Small Model before the goal is saved.
// The goal belongs to the server visit it was set in: when the distilled
// objective answers after a switch, also one away and back, nothing is
// written and no toast is shown. Without a switch the distilled goal is saved.
describe('setSessionGoal across a server switch', () => {
  for (const route of ['to another server', 'away and back', 'without a switch'] as const) {
    test(route === 'without a switch' ? 'saves the distilled objective without a switch' : `writes nothing when the distilled objective answers after a switch ${route}`, async () => {
      const shown = spyOn(toast, 'error');
      let answer: () => void = () => {};
      let asked: () => void = () => {};
      const asking = new Promise<void>((resolve) => { asked = resolve; });
      distill = { asked, answer: new Promise<void>((resolve) => { answer = resolve; }) };
      const homeKey = getRuntimeKey();
      try {
        const saving = setSessionGoal('ses_goal', '/repo', { objective: 'Build the thing. '.repeat(400), tokenBudget: null }, null);
        await asking;
        if (route !== 'without a switch') switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-other' });
        if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: homeKey });
        answer();
        await saving;
        if (route === 'without a switch') {
          expect({ objectivePuts, writes: landedWrites.length, toasts: shown.mock.calls.length }).toEqual({ objectivePuts: [{ content: 'Distilled objective' }], writes: 1, toasts: 0 });
        } else {
          expect({ objectivePuts, landedWrites, toasts: shown.mock.calls.length }).toEqual({ objectivePuts: [], landedWrites: [], toasts: 0 });
        }
      } finally {
        answer();
        distill = null;
        shown.mockRestore();
      }
    });
  }

  // An edit writes the objective file, then the goal. When the switch comes
  // while the objective write is out, the goal is written only on the server
  // that took the objective: never on another server, where the edit fails,
  // and on the first one after coming back, so the edit is not left half done
  // there. A real failure of that write still reaches the caller.
  for (const [route, outcome] of [['to another server', 'refused'], ['away and back', 'written'], ['away and back', 'failed']] as const) {
    test(`an edit whose objective write answers after a switch ${route} ${{ refused: 'fails and writes no goal there', written: 'finishes the goal on the first server', failed: 'reports a failed goal write' }[outcome]}`, async () => {
      const homeKey = getRuntimeKey();
      metadataFails = outcome === 'failed';
      afterObjectiveWrite = () => {
        switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-other' });
        if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: homeKey });
      };

      const saved = await saveEdit().then(() => 'saved', (error: Error) => error.message);

      expect({ saved, writes: landedWrites.map((write) => write.route) }).toEqual({
        refused: { saved: 'runtime changed', writes: [] },
        written: { saved: 'saved', writes: ['conditional'] },
        failed: { saved: 'session metadata update failed: metadata request failed with 500', writes: [] },
      }[outcome]);
    });
  }

  // A goal armed for a message belongs to the visit the message was sent in:
  // set after that visit ended, it asks no Small Model and writes nothing.
  test('a goal set after the visit of its message ended asks nothing and writes nothing', async () => {
    const homeKey = getRuntimeKey();
    const isCurrentVisit = captureRuntimeInstance();
    let asked = 0;
    distill = { asked: () => { asked += 1; }, answer: Promise.resolve() };
    switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-other' });
    switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: homeKey });
    try {
      await setSessionGoal('ses_goal', '/repo', { objective: 'Build the thing. '.repeat(400), tokenBudget: null }, null, homeKey, isCurrentVisit);
    } finally {
      distill = null;
    }

    expect({ asked, objectivePuts, landedWrites }).toEqual({ asked: 0, objectivePuts: [], landedWrites: [] });
  });
});

// A goal removal reads the session before it writes; when that read answers
// after a switch, the removal writes nothing, to either server.
describe('clearSessionGoal across a server switch', () => {
  for (const route of ['to another server', 'away and back'] as const) test(`a goal removal whose session read answers after a switch ${route} writes nothing`, async () => {
    const homeKey = getRuntimeKey();
    afterRead = () => {
      afterRead = () => {};
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-removal-other' });
      if (route === 'away and back') switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: homeKey });
    };

    await expect(clearSessionGoal('ses_goal', '/repo', captureRuntimeInstance())).rejects.toThrow('runtime changed');
    expect(landedWrites).toEqual([]);
  });

  test('a goal removal whose metadata write is still being prepared at a switch away and back writes nothing', async () => {
    const homeKey = getRuntimeKey();
    let holding = false;
    let release: () => void = () => {};
    const held = new Promise<void>((resolve) => { release = resolve; });
    let asked: () => void = () => {};
    const asking = new Promise<void>((resolve) => { asked = resolve; });
    afterRead = () => { holding = true; };
    setRuntimeAuthCredentialProvider(async () => {
      if (!holding) return null;
      asked();
      await held;
      return null;
    });
    try {
      const removing = clearSessionGoal('ses_goal', '/repo', captureRuntimeInstance());
      await asking;
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'goal-removal-other' });
      switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: homeKey });
      release();
      await expect(removing).rejects.toThrow('runtime changed');
      expect(landedWrites).toEqual([]);
    } finally {
      clearRuntimeAuthCredentialProvider();
    }
  });
});
