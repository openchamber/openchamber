import { readFileSync } from 'node:fs';
import path from 'node:path';
import type { Server } from '../stand.ts';
import type { Json } from './types.ts';
import { isObject, parseJson } from './play/json.ts';
import { loadModules } from './play/load.ts';
import { loadRoutes } from './play/routes.ts';
import { buildAllScenes } from './play/derive.ts';
import { createSandbox, removeTree } from './play/sandbox.ts';
import { createStoreRecords } from './play/data.ts';
import { mintTokens } from './play/request.ts';
import { Events, drainStub } from './play/events.ts';
import { registerProjects } from './play/projects.ts';
import { runScene, shrinkWalkScene, type SceneEnvironment, type SceneResult, type Stand, type StandState, type TestHookState } from './play/scene.ts';
import { reportRun } from './play/report.ts';

const sleep = (ms: number) => Bun.sleep(ms);

const SCENES = import.meta.dir;
const HERE = path.dirname(SCENES);

const rawArgs = process.argv.slice(2);
const positional: string[] = [];
let only: RegExp | undefined;
let derived = false;
let walkCount = 0;
let seed = '1';
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === undefined) continue;
  if (arg === '--only') { const value = rawArgs[i + 1]; if (!value) usage('--only needs a regexp'); try { only = new RegExp(value); } catch { usage('--only needs a valid regexp'); } i += 1; }
  else if (arg === '--derived') derived = true;
  else if (arg === '--walk') { walkCount = Number(rawArgs[i + 1]); if (!Number.isInteger(walkCount) || walkCount < 0) usage('--walk needs a count'); i += 1; }
  else if (arg === '--seed') { seed = rawArgs[i + 1] ?? '1'; i += 1; }
  else if (arg.startsWith('--')) usage(`unknown option ${arg}`);
  else positional.push(arg);
}
function usage(message?: string): never {
  if (message) console.error(`run: ${message}`);
  console.error('Usage: bun scenes/run.ts <state.json[,state2.json...]> <old,target> <out.json> [--only regexp] [--derived] [--walk N --seed S]');
  process.exit(2);
}
if (positional.length !== 3) usage();
const stateList = positional[0];
const pairArg = positional[1];
const outPath = positional[2];
if (stateList === undefined || pairArg === undefined || outPath === undefined) usage();
const pairNames = pairArg.split(',', 2);
const oldPairName = pairNames[0];
const targetPairName = pairNames[1];
if (oldPairName === undefined || targetPairName === undefined || !oldPairName || !targetPairName) usage('<old,target> needs two server names');

const sandbox = createSandbox(SCENES);
const routesPath = path.join(HERE, '..', 'lab', 'routes', 'old-server.tsv');
const { baseScenes, canon } = await loadModules(SCENES);
const routes = loadRoutes(routesPath);
const allScenes = buildAllScenes(baseScenes, canon, routes, derived, walkCount, seed);
const onlyPattern = only;
const selectedScenes = allScenes.filter((scene) => {
  if (!onlyPattern) return true;
  if (onlyPattern.test(scene.id)) return true;
  return scene.steps.some((step) => onlyPattern !== undefined && onlyPattern.test(`${step.method ?? ''} ${step.path ?? ''}`));
});
if (selectedScenes.length === 0) {
  console.error('run: no scenes selected, nothing compared');
  sandbox.cleanup();
  process.exit(2);
}

const parseServer = (value: Json | undefined): Server => {
  if (!isObject(value)) throw new Error('server must be an object');
  const name = value.name;
  const dir = value.dir;
  const url = value.url;
  const cookie = value.cookie;
  const stub = value.stub;
  if (typeof name !== 'string' || typeof dir !== 'string' || typeof url !== 'string' || typeof cookie !== 'string' || typeof stub !== 'string') {
    throw new Error('server needs name, dir, url, cookie and stub');
  }
  const server: Server = { name, dir, url, cookie, stub, hook: typeof value.hook === 'string' ? value.hook : '' };
  if (typeof value.open === 'boolean') server.open = value.open;
  if (typeof value.openCookie === 'string') server.openCookie = value.openCookie;
  if (typeof value.world === 'string') server.world = value.world;
  return server;
};

const parseStandState = (text: string): StandState => {
  const value = parseJson(text);
  if (!isObject(value) || !Array.isArray(value.servers)) throw new Error('state needs servers');
  const servers = value.servers.map((item) => parseServer(item));
  const old = typeof value.old === 'string' ? value.old : '';
  return { old, servers };
};

const statePaths = stateList.split(',').map((item) => item.trim()).filter(Boolean);
const stands: Stand[] = [];
for (const [index, statePath] of statePaths.entries()) {
  let state: StandState;
  try { state = parseStandState(readFileSync(statePath, 'utf8')); } catch (error) { console.error(`run: cannot read ${statePath}: ${String(error)}`); sandbox.cleanup(); process.exit(2); }
  const old = state.servers.find((server) => server.name === oldPairName);
  const target = state.servers.find((server) => server.name === targetPairName);
  if (!old || !target || old.dir === target.dir) { console.error(`run: ${statePath} has no ${pairArg}`); sandbox.cleanup(); process.exit(2); }
  stands.push({ index, state, old, target, pairLabel: pairArg });
}
if (stands.length === 0) { console.error('run: no stands'); sandbox.cleanup(); process.exit(2); }

const stores = createStoreRecords();
const env: SceneEnvironment = { sandbox, routes, stores, settleGenerated: derived || walkCount > 0 };

try {
  await Promise.all(stands.map(async (stand) => {
    await registerProjects(stand, selectedScenes);
    stand.tokens = await mintTokens(stand.old);
    stand.targetTokens = await mintTokens(stand.target);
    const eventsOld = new Events(stand.old);
    const eventsTarget = new Events(stand.target);
    stand.events = eventsOld;
    stand.targetEvents = eventsTarget;
    await Promise.all([eventsOld.ready(), eventsTarget.ready()]);
    await sleep(120);
    await Promise.all([drainStub(stand.old), drainStub(stand.target)]);
    eventsOld.events.length = 0;
    eventsTarget.events.length = 0;
  }));
} catch (error) {
  console.error(`run: setup failed: ${error instanceof Error ? error.message : String(error)}`);
  for (const stand of stands) {
    stand.events?.stop();
    stand.targetEvents?.stop();
  }
  sandbox.cleanup();
  process.exit(2);
}

const testHookState: TestHookState = { skipShServers: new Set((process.env.PARITY_TEST_SKIP_SH ?? '').split(',').map((item) => item.trim()).filter(Boolean)) };
const work = [...selectedScenes];
const results: SceneResult[] = [];
let nextIndex = 0;
let comparedAtAll = 0;
const startedAt = performance.now();
await Promise.all(stands.map(async (stand) => {
  for (;;) {
    const index = nextIndex;
    nextIndex += 1;
    if (index >= work.length) return;
    const scene = work[index];
    if (scene === undefined) return;
    try {
      let result = await runScene(stand, scene, undefined, testHookState, env);
      comparedAtAll += result.steps;
      const walkScene = scene.id.startsWith('w_');
      const firstDiff = result.diffs[0];
      if (walkScene && firstDiff !== undefined) {
        const minimized = await shrinkWalkScene(stand, { ...scene, steps: scene.steps }, result, firstDiff, testHookState, env);
        if (minimized.minimized) result = { ...minimized, scene, minimized: minimized.minimized };
      }
      results.push({ ...result, scene });
    } catch (error) {
      console.error(`run: scene ${scene.id} on stand ${stand.index} failed: ${error instanceof Error ? error.message : String(error)}`);
      results.push({ scene, steps: 0, diffs: [{ scene: scene.id, step: 0, request: '', name: 'scene failed', old: '', now: error instanceof Error ? error.message : String(error) }] });
    }
  }
}));

const order = new Map(selectedScenes.map((scene, index) => [scene.id, index]));
results.sort((a, b) => (order.get(a.scene.id) ?? 0) - (order.get(b.scene.id) ?? 0));
const elapsed = (performance.now() - startedAt) / 1000;

for (const stand of stands) {
  stand.events?.stop();
  stand.targetEvents?.stop();
}
for (const stand of stands) for (const server of [stand.old, stand.target]) {
  removeTree(path.join(server.dir, 's', '.fixtures'));
}
for (const stand of stands) for (const server of [stand.old, stand.target]) {
  removeTree(path.join(server.dir, 's'));
}
sandbox.cleanup();

const exitCode = reportRun({
  pair: pairArg,
  states: statePaths,
  results,
  routes,
  standsCount: stands.length,
  outPath,
  elapsed,
  comparedAtAll,
});
process.exit(exitCode);
