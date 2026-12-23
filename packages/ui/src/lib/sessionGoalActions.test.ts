import { beforeEach, describe, expect, test } from 'bun:test';
import { isDeepStrictEqual } from 'node:util';
import { z } from 'zod';
import type { Metadata } from '@/lib/opencode/model';
import { directoryEnvironment } from '@/stores/test-support/directoryEnvironment';
import { getRuntimeKey, switchRuntimeEndpoint } from '@/lib/runtime-switch';
import { ChildStoreManager } from '@/sync/child-store';
import { setSyncRefs } from '@/sync/sync-refs';
import { setActionRefs } from '@/sync/session-actions';
import { useSelectionStore } from '@/sync/selection-store';
import { useSessionUIStore } from '@/sync/session-ui-store';
import { useConfigStore } from '@/stores/useConfigStore';
import { useGlobalSessionsStore } from '@/stores/useGlobalSessionsStore';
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
let afterMetadataWrite = () => {};
const objectivePuts: Metadata[] = [];
const landedWrites: Array<{ route: 'conditional' | 'plain'; patch: Metadata }> = [];
const events: string[] = [];
const modelSwitches: Metadata[] = [];
let modelSwitchResponse: () => Promise<Response> = async () => new Response(null, { status: 204 });

environment.respond(async (url, init) => {
  const body = init?.body ? recordSchema.parse(JSON.parse(String(init.body))) : {};
  if (url.pathname === '/api/session/ses_goal/model' && init?.method === 'POST') {
    events.push('model');
    modelSwitches.push(body);
    return modelSwitchResponse();
  }
  if (url.pathname === '/api/session/ses_goal') {
    const session = {
      id: 'ses_goal', projectID: 'p', title: 'Goal', location: { directory: '/repo' }, metadata: stored,
      model: { providerID: 'anthropic', id: 'claude-sonnet', variant: 'high' },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    };
    afterRead();
    return Response.json({ data: session });
  }
  if (url.pathname === '/api/goals/objective/ses_goal' && init?.method === 'PUT') {
    events.push('objective');
    objectivePuts.push(body);
    if (objectiveServer === 'fails') return Response.json({ error: 'write failed' }, { status: 500 });
    const checked = objectiveServer === 'checks the goal' && body.goalId !== undefined;
    if (checked && (storedGoal().id !== body.goalId || storedGoal().status === 'complete')) return Response.json({ error: 'goal changed' }, { status: 409 });
    afterObjectiveWrite();
    return Response.json(checked ? { ok: true, goalId: body.goalId } : { ok: true });
  }
  if (url.pathname === '/api/openchamber/sessions/ses_goal/metadata/compare-and-set') {
    if (!isDeepStrictEqual(body.expected, stored)) return Response.json({ metadata: stored, conflict: true });
    events.push('metadata');
    landedWrites.push({ route: 'conditional', patch: recordSchema.parse(body.patch) });
    return Response.json({ metadata: stored, conflict: false });
  }
  if (url.pathname === '/api/openchamber/sessions/ses_goal/metadata') {
    events.push('metadata');
    landedWrites.push({ route: 'plain', patch: recordSchema.parse(body.patch) });
    afterMetadataWrite();
    return Response.json({ metadata: stored });
  }
  throw new Error(`Unexpected request: ${url}`);
});

const { opencodeClient } = await import('@/lib/opencode/client');
const { setSessionGoal, setSessionGoalStatus } = await import('./sessionGoalActions');

const dialogGoal = getSessionGoal({ metadata: { openchamber: { goal: goal({}) } } });
const saveEdit = () => setSessionGoal('ses_goal', '/repo', { objective: 'Edited objective', tokenBudget: 50_000 }, dialogGoal);
let testRuntime = 0;

beforeEach(async () => {
  switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey: `goal-actions-${++testRuntime}` });
  opencodeClient.reconnectToRuntimeBaseUrl();
  await environment.settle();
  const childStores = new ChildStoreManager();
  childStores.ensureChild('/repo', { bootstrap: false }).setState({
    session: [{
      id: 'ses_goal', projectID: 'p', directory: '/repo', title: 'Goal', metadata: {},
      model: { providerID: 'anthropic', id: 'claude-sonnet', variant: 'high' },
      cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } }, time: { created: 1, updated: 1 },
    }],
  });
  setSyncRefs(opencodeClient.getSdkClient(), childStores, '/repo', () => undefined);
  setActionRefs(childStores, () => '/repo');
  useSessionUIStore.setState({ currentSessionId: 'ses_goal' });
  useSelectionStore.setState({ sessionPickedModels: new Map(), sessionPickedAgents: new Map() });
  useConfigStore.setState({
    currentProviderId: 'anthropic',
    currentModelId: 'claude-sonnet',
    currentVariant: 'high',
    currentVariantSelection: { override: 'high', inherited: undefined },
  });
  stored = { openchamber: { goal: goal({}) } };
  objectiveServer = 'checks the goal';
  afterObjectiveWrite = afterRead = afterMetadataWrite = () => {};
  objectivePuts.length = landedWrites.length = events.length = modelSwitches.length = 0;
  modelSwitchResponse = async () => new Response(null, { status: 204 });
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

describe('setSessionGoalStatus flushing unsent composer model picks', () => {
  const pauseWithPick = () => {
    const pausedGoal = goal({ status: 'paused' });
    stored = { openchamber: { goal: pausedGoal } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: 'low',
      currentVariantSelection: { override: 'low', inherited: undefined },
    });
    useSelectionStore.getState().pickSessionModel('ses_goal', 'openai', 'gpt-astra');
    return pausedGoal;
  };
  const saveGoal = (shown: Metadata) =>
    setSessionGoal('ses_goal', '/repo', { objective: 'Edited objective', tokenBudget: 50_000 }, getSessionGoal({ metadata: { openchamber: { goal: shown } } }));

  test('switches the session model and effort before resuming and settles the pick', async () => {
    stored = { openchamber: { goal: goal({ status: 'paused' }) } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: 'medium',
      currentVariantSelection: { override: 'medium', inherited: undefined },
    });
    useSelectionStore.getState().pickSessionModel('ses_goal', 'openai', 'gpt-astra');

    await setSessionGoalStatus('ses_goal', '/repo', 'active');

    expect(events).toEqual(['model', 'metadata']);
    expect(modelSwitches).toEqual([{ model: { providerID: 'openai', id: 'gpt-astra', variant: 'medium' } }]);
    expect(useSelectionStore.getState().getSessionModelPick('ses_goal')).toBeNull();
  });

  test('does not switch the session model when no unsent composer pick exists', async () => {
    stored = { openchamber: { goal: goal({ status: 'paused' }) } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: 'medium',
      currentVariantSelection: { override: 'medium', inherited: undefined },
    });

    await setSessionGoalStatus('ses_goal', '/repo', 'active');

    expect(events).toEqual(['metadata']);
    expect(modelSwitches).toEqual([]);
  });

  test('keeps the goal paused and preserves the pick when switching the model fails', async () => {
    stored = { openchamber: { goal: goal({ status: 'paused' }) } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: undefined,
      currentVariantSelection: { override: undefined, inherited: undefined },
    });
    useSelectionStore.getState().pickSessionModel('ses_goal', 'openai', 'gpt-astra');
    modelSwitchResponse = async () => Response.json({ error: 'switch refused' }, { status: 500 });

    await expect(setSessionGoalStatus('ses_goal', '/repo', 'active')).rejects.toThrow();

    expect(landedWrites).toEqual([]);
    expect(useSelectionStore.getState().getSessionModelPick('ses_goal')).toEqual({
      providerId: 'openai',
      modelId: 'gpt-astra',
    });
  });

  test('does not resume when the runtime switches while switching the model', async () => {
    stored = { openchamber: { goal: goal({ status: 'paused' }) } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: undefined,
      currentVariantSelection: { override: undefined, inherited: undefined },
    });
    useSelectionStore.getState().pickSessionModel('ses_goal', 'openai', 'gpt-astra');
    modelSwitchResponse = async () => {
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'switched-runtime' });
      return new Response(null, { status: 204 });
    };

    await expect(setSessionGoalStatus('ses_goal', '/repo', 'active')).rejects.toThrow('Goal was not updated because the runtime changed.');

    expect(landedWrites).toEqual([]);
  });

  test('flushes an unsent composer pick when saving an edit to a paused goal', async () => {
    const pausedGoal = goal({ status: 'paused' });
    stored = { openchamber: { goal: pausedGoal } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: 'low',
      currentVariantSelection: { override: 'low', inherited: undefined },
    });
    useSelectionStore.getState().pickSessionModel('ses_goal', 'openai', 'gpt-astra');

    await setSessionGoal('ses_goal', '/repo', { objective: 'Edited objective', tokenBudget: 50_000 }, getSessionGoal({ metadata: { openchamber: { goal: pausedGoal } } }));

    expect(events).toEqual(['model', 'objective', 'metadata']);
    expect(modelSwitches).toEqual([{ model: { providerID: 'openai', id: 'gpt-astra', variant: 'low' } }]);
    expect(useSelectionStore.getState().getSessionModelPick('ses_goal')).toBeNull();
  });

  test('keeps the objective, the metadata and the pick when the model switch fails on Save', async () => {
    const pausedGoal = pauseWithPick();
    modelSwitchResponse = async () => Response.json({ error: 'switch refused' }, { status: 500 });

    await expect(saveGoal(pausedGoal)).rejects.toThrow('session.switchModel failed');

    expect(events).toEqual(['model']);
    expect(useSelectionStore.getState().getSessionModelPick('ses_goal')).toEqual({ providerId: 'openai', modelId: 'gpt-astra' });
  });

  for (const [change, fields] of [['completed', { status: 'complete' }], ['replaced', { id: 'goal-2', status: 'paused' }]] as const) {
    test(`does not switch the model when the paused goal was ${change} by another client before Save`, async () => {
      const pausedGoal = pauseWithPick();
      stored = { openchamber: { goal: goal(fields) } };

      await expect(saveGoal(pausedGoal)).rejects.toThrow('Goal changed before the edit was saved');

      expect(events).toEqual([]);
    });
  }

  for (const [direction, returns] of [['away', false], ['away and back', true]] as const) {
    const switchRuntime = () => {
      const runtimeKey = getRuntimeKey();
      switchRuntimeEndpoint({ apiBaseUrl: 'https://other.test', runtimeKey: 'switched-runtime' });
      if (returns) switchRuntimeEndpoint({ apiBaseUrl: 'https://local.test', runtimeKey });
    };
    const switchOnRead = (target: number) => {
      let reads = 0;
      afterRead = () => { if (++reads === target) switchRuntime(); };
    };

    test(`Resume writes nothing after a runtime switch ${direction} during the metadata read`, async () => {
      stored = { openchamber: { goal: goal({ status: 'paused' }) } };
      switchOnRead(1);

      await expect(setSessionGoalStatus('ses_goal', '/repo', 'active')).rejects.toThrow('runtime changed');

      expect(events).toEqual([]);
    });

    test(`Save writes nothing after a runtime switch ${direction} during its goal check`, async () => {
      const pausedGoal = pauseWithPick();
      switchOnRead(1);

      await expect(saveGoal(pausedGoal)).rejects.toThrow('runtime changed');

      expect(events).toEqual([]);
    });

    test(`Save writes no metadata after a runtime switch ${direction} during the metadata read`, async () => {
      const pausedGoal = pauseWithPick();
      switchOnRead(2);

      await expect(saveGoal(pausedGoal)).rejects.toThrow('runtime changed');

      expect(events).toEqual(['model', 'objective']);
    });

    test(`Save writes no metadata after a runtime switch ${direction} during the objective write`, async () => {
      const pausedGoal = pauseWithPick();
      afterObjectiveWrite = switchRuntime;

      await expect(saveGoal(pausedGoal)).rejects.toThrow('runtime changed');

      expect(events).toEqual(['model', 'objective']);
    });

    test(`Resume does not apply its result locally after a runtime switch ${direction} during the write`, async () => {
      stored = { openchamber: { goal: goal({ status: 'paused' }) } };
      afterMetadataWrite = switchRuntime;
      const before = useGlobalSessionsStore.getState().entityById.get('ses_goal');

      await expect(setSessionGoalStatus('ses_goal', '/repo', 'active')).rejects.toThrow('runtime changed');

      expect(events).toEqual(['metadata']);
      expect(useGlobalSessionsStore.getState().entityById.get('ses_goal')).toBe(before);
    });
  }

  test('does not switch the session model when saving against a completed goal', async () => {
    const completedGoal = goal({ status: 'complete' });
    stored = { openchamber: { goal: completedGoal } };
    useConfigStore.setState({
      currentProviderId: 'openai',
      currentModelId: 'gpt-astra',
      currentVariant: 'low',
      currentVariantSelection: { override: 'low', inherited: undefined },
    });
    useSelectionStore.getState().pickSessionModel('ses_goal', 'openai', 'gpt-astra');

    await expect(setSessionGoal('ses_goal', '/repo', { objective: 'Edited objective', tokenBudget: 50_000 }, getSessionGoal({ metadata: { openchamber: { goal: completedGoal } } }))).rejects.toThrow('Goal changed before the edit was saved');

    expect(events).toEqual([]);
    expect(modelSwitches).toEqual([]);
  });
});
