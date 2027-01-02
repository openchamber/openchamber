import path from 'node:path';
import { walk } from '../../compare.ts';
import type { Server } from '../../stand.ts';
import type { Json, Scene, Step } from '../types.ts';
import { canonVars, expandStep, fieldMatches, fieldValue, keepOrigin, keepValue } from './template.ts';
import { buildRequest, sendRequest, settled, type BuiltRequest, type SideReply, type Tokens } from './request.ts';
import { prepareFixture, type FixtureInfo } from './fixtures.ts';
import { Events, drainStub, type EventItem } from './events.ts';
import { matchRoute, type Route } from './routes.ts';
import { hostSceneRoot, removeTree, snapshot, type Sandbox } from './sandbox.ts';
import { makeSceneIds, normalizeText, type SceneIds } from './normalize.ts';
import { changedData, rememberStores, type StoreRecords } from './data.ts';
import {
  diffBody, diffData, diffEvents, diffHeaders, diffOpenCode, diffSnapshot, diffStatus, rawDiffsToRecords, sentFromStub,
  type DiffRecord, type RawDiff,
} from './diff.ts';

const sleep = (ms: number) => Bun.sleep(ms);

export type StandState = { old: string; servers: Server[] };
export type Stand = {
  index: number;
  state: StandState;
  old: Server;
  target: Server;
  pairLabel: string;
  tokens?: Tokens;
  targetTokens?: Tokens;
  events?: Events;
  targetEvents?: Events;
  fixtureInfo?: Map<string, FixtureInfo>;
};
export type TestHookState = { skipShServers: Set<string> };
export type SceneResult = { scene: Scene; steps: number; diffs: DiffRecord[]; minimized?: Scene };
export type SceneEnvironment = { sandbox: Sandbox; routes: Route[]; stores: StoreRecords; settleGenerated: boolean };

type PendingRequest = { old: Promise<SideReply>; now: Promise<SideReply>; builtOld: BuiltRequest; builtNow: BuiltRequest };
type StepCollect = {
  oldReply: SideReply; nowReply: SideReply; builtOld: BuiltRequest; builtNow: BuiltRequest;
  eventsOld: EventItem[]; eventsNow: EventItem[];
  snapOld: string; snapNow: string;
  dataOld: Record<string, Json>; dataNow: Record<string, Json>;
  openOld: string[]; openNow: string[];
  statusOnly: boolean;
  started?: boolean;
  afterDataOld: Map<string, string>; afterDataNow: Map<string, string>;
  endEventsOld: number; endEventsNow: number;
};

const addressFor = (built: BuiltRequest, routes: Route[]): string => {
  if (built.method === 'SH') return 'sh';
  const pathname = built.target.split('?')[0] ?? '/';
  const route = matchRoute(routes, built.method, pathname);
  return route ? `${route.method} ${route.path}` : `${built.method} ${pathname}`;
};

export async function collectStep(stand: Stand, scene: Scene, step: Step, sideOldVars: Record<string, string>, sideNowVars: Record<string, string>, marks: { eventsOld: number; eventsNow: number; dataOld: Map<string, string>; dataNow: Map<string, string> }, keepOld: Record<string, string>, keepNow: Record<string, string>, testState: TestHookState, hostSafe: boolean, pending: Map<string, PendingRequest>, idsOld: SceneIds, idsNow: SceneIds, env: SceneEnvironment): Promise<StepCollect> {
  const oldTokens = stand.tokens;
  const targetTokens = stand.targetTokens;
  if (!oldTokens || !targetTokens) throw new Error('stand tokens are not ready');
  const traceStep = process.env.PARITY_TRACE ? { t0: performance.now(), t1: 0, t2: 0, t3: 0 } : null;
  const stepOld = expandStep(step, sideOldVars);
  const stepNow = expandStep(step, sideNowVars);
  let oldReply: SideReply; let nowReply: SideReply;
  let builtOld: BuiltRequest = { method: 'GET', target: '/', headers: {}, description: '' };
  let builtNow: BuiltRequest = builtOld;
  let statusOnly = false;
  let requestCount = 0;
  let answeredOld = false;
  if (stepOld.start !== undefined || stepNow.start !== undefined) {
    const name = stepOld.start ?? stepNow.start ?? '';
    builtOld = buildRequest(stand.old, oldTokens, stepOld);
    builtNow = buildRequest(stand.target, targetTokens, stepNow);
    pending.set(name, {
      old: sendRequest(stand.old, builtOld, idsOld),
      now: sendRequest(stand.target, builtNow, idsNow),
      builtOld, builtNow,
    });
    const marker: SideReply = { status: 0, headers: {}, body: '', text: true, raw: '' };
    return {
      oldReply: marker, nowReply: marker, builtOld, builtNow, eventsOld: [], eventsNow: [], snapOld: '', snapNow: '',
      dataOld: {}, dataNow: {}, openOld: [], openNow: [], statusOnly: true, started: true,
      afterDataOld: marks.dataOld, afterDataNow: marks.dataNow,
      endEventsOld: marks.eventsOld, endEventsNow: marks.eventsNow,
    };
  } else if (stepOld.join !== undefined || stepNow.join !== undefined) {
    const name = stepOld.join ?? stepNow.join ?? '';
    const entry = pending.get(name);
    if (!entry) throw new Error(`join: no started request named ${name}`);
    [oldReply, nowReply] = await Promise.all([entry.old, entry.now]);
    builtOld = entry.builtOld;
    builtNow = entry.builtNow;
    requestCount = 1;
    if (oldReply.status < 400) answeredOld = true;
    statusOnly = oldReply.status !== nowReply.status;
  } else if (stepOld.sh !== undefined) {
    const runShell = async (server: Server, shell: string): Promise<void> => {
      if (testState.skipShServers.has(server.name)) return;
      await env.sandbox.runBwrap(server, { cwd: `/p/s/${scene.id}/repo`, shell, timeoutMs: 30_000 });
    };
    await Promise.all([runShell(stand.old, stepOld.sh), runShell(stand.target, stepNow.sh ?? stepOld.sh)]);
    const marker: SideReply = { status: 0, headers: {}, body: '', text: true, raw: '' };
    oldReply = marker; nowReply = marker;
    builtOld = { method: 'SH', target: stepOld.sh, headers: {}, description: `sh ${stepOld.sh}` };
    builtNow = { method: 'SH', target: stepNow.sh ?? stepOld.sh, headers: {}, description: `sh ${stepNow.sh ?? stepOld.sh}` };
    statusOnly = false;
  } else {
    builtOld = buildRequest(stand.old, oldTokens, stepOld);
    builtNow = buildRequest(stand.target, targetTokens, stepNow);
    if (stepOld.until) {
      const began = Date.now();
      for (;;) {
        [oldReply, nowReply] = await Promise.all([sendRequest(stand.old, builtOld, idsOld), sendRequest(stand.target, builtNow, idsNow)]);
        requestCount += 1;
        if (oldReply.status < 400) answeredOld = true;
        if (fieldMatches(oldReply.raw, stepOld.until) && fieldMatches(nowReply.raw, stepOld.until)) break;
        if (Date.now() - began > 20_000) break;
        await sleep(100);
      }
    } else {
      [oldReply, nowReply] = await Promise.all([sendRequest(stand.old, builtOld, idsOld), sendRequest(stand.target, builtNow, idsNow)]);
      requestCount = 1;
      if (oldReply.status < 400) answeredOld = true;
    }
    statusOnly = oldReply.status !== nowReply.status;
    if (env.settleGenerated) await Promise.all([settled(stand.old, builtOld, oldReply), settled(stand.target, builtNow, nowReply)]);
  }
  if (builtOld.method !== 'SH') {
    const pathname = builtOld.target.split('?')[0] ?? '/';
    const route = matchRoute(env.routes, builtOld.method, pathname);
    if (route) {
      route.requests += requestCount;
      if (answeredOld) route.answered = true;
    }
  }
  if (stepOld.keep) for (const [name, field] of Object.entries(stepOld.keep)) {
    if (builtOld.method === 'SH') continue;
    const keptOld = keepValue(fieldValue(oldReply.raw, field));
    keepOld[name] = keptOld;
    sideOldVars[name] = keptOld;
    keepOrigin(sideOldVars, name);
    const keptNow = keepValue(fieldValue(nowReply.raw, field));
    keepNow[name] = keptNow;
    sideNowVars[name] = keptNow;
    keepOrigin(sideNowVars, name);
  }
  if (traceStep) traceStep.t1 = performance.now();
  let snapOld = ''; let snapNow = '';
  const openPromise = Promise.all([drainStub(stand.old), drainStub(stand.target)]);
  if (!statusOnly) {
    const [rawSnapOld, rawSnapNow] = await Promise.all([snapshot(env.sandbox, stand.old, scene.id, hostSafe), snapshot(env.sandbox, stand.target, scene.id, hostSafe)]);
    snapOld = normalizeText(rawSnapOld, stand.old, idsOld);
    snapNow = normalizeText(rawSnapNow, stand.target, idsNow);
    await sleep(3);
  }
  const [openEntriesOld, openEntriesNow] = await openPromise;
  const openOld = sentFromStub(openEntriesOld, stand.old, idsOld);
  const openNow = sentFromStub(openEntriesNow, stand.target, idsNow);
  if (traceStep) traceStep.t2 = performance.now();
  if (traceStep) traceStep.t3 = performance.now();
  const afterMarksOld = walk(path.join(stand.old.dir, 'data'));
  const afterMarksNow = walk(path.join(stand.target.dir, 'data'));
  if (traceStep) console.error(`  tinternal req=${Math.round(traceStep.t1 - traceStep.t0)} stub=${Math.round(traceStep.t2 - traceStep.t1)} snap=${Math.round(traceStep.t3 - traceStep.t2)} tail=${Math.round(performance.now() - traceStep.t3)}`);
  const eventsOld = statusOnly ? [] : (stand.events?.events.slice(marks.eventsOld) ?? []);
  const eventsNow = statusOnly ? [] : (stand.targetEvents?.events.slice(marks.eventsNow) ?? []);
  const dataOld = changedData(env.stores, stand.old, marks.dataOld, afterMarksOld, idsOld);
  const dataNow = changedData(env.stores, stand.target, marks.dataNow, afterMarksNow, idsNow);
  return {
    oldReply, nowReply, builtOld, builtNow, eventsOld, eventsNow, snapOld, snapNow, dataOld, dataNow, openOld, openNow, statusOnly,
    afterDataOld: afterMarksOld, afterDataNow: afterMarksNow,
    endEventsOld: stand.events?.events.length ?? 0,
    endEventsNow: stand.targetEvents?.events.length ?? 0,
  };
}

export async function runScene(stand: Stand, scene: Scene, overrideSteps: Step[] | undefined, testHook: TestHookState | undefined, env: SceneEnvironment): Promise<SceneResult> {
  const hooks = testHook ?? { skipShServers: new Set<string>() };
  const old = stand.old; const target = stand.target;
  const traceStart = performance.now();
  rememberStores(env.stores, old); rememberStores(env.stores, target);
  try {
    await Promise.all([prepareFixture(stand, old, scene.repo, scene.id, env.sandbox), prepareFixture(stand, target, scene.repo, scene.id, env.sandbox)]);
  } catch (error) {
    removeTree(hostSceneRoot(old, scene.id));
    removeTree(hostSceneRoot(target, scene.id));
    throw error;
  }
  if (process.env.PARITY_TRACE) console.error(`trace ${scene.id} prepare ${Math.round(performance.now() - traceStart)}ms`);
  const dataDirOld = path.join(old.dir, 'data'); const dataDirTarget = path.join(target.dir, 'data');
  const infoOld = stand.fixtureInfo?.get(`${old.dir}\0${scene.repo}`);
  const infoNow = stand.fixtureInfo?.get(`${target.dir}\0${scene.repo}`);
  const hostSafe = infoOld !== undefined && infoNow !== undefined && !infoOld.rebuild && !infoNow.rebuild;
  const marks = { eventsOld: stand.events?.events.length ?? 0, eventsNow: stand.targetEvents?.events.length ?? 0, dataOld: walk(dataDirOld), dataNow: walk(dataDirTarget) };
  const varsOld = canonVars(scene);
  const varsNow = canonVars(scene);
  const keepOld: Record<string, string> = {}; const keepNow: Record<string, string> = {};
  const idsOld = makeSceneIds(old); const idsNow = makeSceneIds(target);
  const pending = new Map<string, PendingRequest>();
  const steps = overrideSteps ?? scene.steps;
  const diffs: DiffRecord[] = [];
  let comparedSteps = 0;
  try {
    for (const [idx, step] of steps.entries()) {
      comparedSteps += 1;
      const stepStart = performance.now();
      const collected = await collectStep(stand, scene, step, varsOld, varsNow, marks, keepOld, keepNow, hooks, hostSafe, pending, idsOld, idsNow, env);
      if (process.env.PARITY_TRACE) console.error(`trace ${scene.id}#${idx + 1} step ${Math.round(performance.now() - stepStart)}ms hostSafe=${hostSafe}`);
      if (collected.started) continue;
      const request = collected.builtOld.description;
      const address = collected.builtOld.method === 'SH' ? 'sh' : addressFor(collected.builtOld, env.routes);
      if (process.env.PARITY_STATUS) console.error(`${scene.id}#${idx + 1} ${address} old=${collected.oldReply.status} now=${collected.nowReply.status} ${request.slice(0, 180)}`);
      if (process.env.PARITY_STATUS && collected.nowReply.status >= 400) console.error(`   now ${JSON.stringify(collected.nowReply.body)?.slice(0, 300)}`);
      let raws: RawDiff[] = [];
      if (collected.oldReply.status !== collected.nowReply.status) {
        raws = [diffStatus(collected.oldReply.status, collected.nowReply.status)];
      } else if (collected.builtOld.method !== 'SH') {
        raws = [
          ...diffBody(collected.oldReply, collected.nowReply),
          ...diffHeaders(collected.oldReply.headers, collected.nowReply.headers),
          ...diffOpenCode(collected.openOld, collected.openNow),
          ...diffSnapshot(collected.snapOld, collected.snapNow),
          ...diffData(env.stores, collected.dataOld, collected.dataNow, old, target, idsOld, idsNow),
          ...diffEvents(collected.eventsOld, collected.eventsNow, old, target, idsOld, idsNow),
        ];
      } else {
        raws = [
          ...diffSnapshot(collected.snapOld, collected.snapNow),
          ...diffData(env.stores, collected.dataOld, collected.dataNow, old, target, idsOld, idsNow),
          ...diffEvents(collected.eventsOld, collected.eventsNow, old, target, idsOld, idsNow),
        ];
      }
      if (raws.length > 0 && collected.oldReply.status === collected.nowReply.status) {
        const onlyTransient = raws.every((item) => /^(snapshot|data|events)/.test(item.rawName));
        if (onlyTransient && collected.builtOld.method !== 'SH') {
          await sleep(80);
          const [rawSnapOld, rawSnapNow] = await Promise.all([snapshot(env.sandbox, old, scene.id, hostSafe), snapshot(env.sandbox, target, scene.id, hostSafe)]);
          const snapOld = normalizeText(rawSnapOld, old, idsOld);
          const snapNow = normalizeText(rawSnapNow, target, idsNow);
          const afterOld = walk(dataDirOld); const afterNow = walk(dataDirTarget);
          let lateOld = collected.eventsOld; let lateNow = collected.eventsNow;
          if (stand.events) lateOld = stand.events.events.slice(marks.eventsOld);
          if (stand.targetEvents) lateNow = stand.targetEvents.events.slice(marks.eventsNow);
          const retry = [
            ...diffSnapshot(snapOld, snapNow),
            ...diffData(env.stores, changedData(env.stores, old, marks.dataOld, afterOld, idsOld), changedData(env.stores, target, marks.dataNow, afterNow, idsNow), old, target, idsOld, idsNow),
            ...diffEvents(lateOld, lateNow, old, target, idsOld, idsNow),
          ];
          raws = raws.filter((item) => !/^(snapshot|data|events)/.test(item.rawName)).concat(retry);
        }
      }
      diffs.push(...rawDiffsToRecords(scene, idx + 1, request, address, raws));
      marks.dataOld = collected.afterDataOld;
      marks.dataNow = collected.afterDataNow;
      marks.eventsOld = collected.endEventsOld;
      marks.eventsNow = collected.endEventsNow;
    }
  } finally {
    removeTree(hostSceneRoot(old, scene.id));
    removeTree(hostSceneRoot(target, scene.id));
  }
  return { scene, steps: comparedSteps, diffs };
}

export async function shrinkWalkScene(stand: Stand, scene: Scene, initial: SceneResult, targetDiff: DiffRecord, hooks: TestHookState, env: SceneEnvironment): Promise<SceneResult> {
  let current = scene;
  let best = initial;
  if (!best.diffs.some((item) => item.name === targetDiff.name)) return best;
  let attempts = 0;
  let improved = true;
  while (improved && current.steps.length > 1 && attempts < 24) {
    improved = false;
    for (let i = 0; i < current.steps.length && attempts < 24; i += 1) {
      const candidate: Scene = { ...current, steps: [...current.steps.slice(0, i), ...current.steps.slice(i + 1)] };
      const result = await runScene(stand, candidate, undefined, hooks, env);
      attempts += 1;
      if (result.diffs.some((item) => item.name === targetDiff.name)) {
        current = candidate;
        best = { ...result, scene: current };
        improved = true;
        break;
      }
    }
  }
  return { ...best, scene, minimized: current };
}
