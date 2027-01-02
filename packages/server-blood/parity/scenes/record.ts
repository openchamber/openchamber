import { spawn } from 'bun';
import { gzipSync } from 'node:zlib';
import { mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import path from 'node:path';
import { walk } from '../compare.ts';
import type { Server } from '../stand.ts';
import type { Json, Scene } from './types.ts';
import { isObject, parseJson, type JsonObject } from './play/json.ts';
import { loadModules } from './play/load.ts';
import { fieldMatches, fieldValue, keepValue, type Vars } from './play/template.ts';
import { expandStep, inOrder } from './play/record-template.ts';
import { recordableScenes, selectedDerivedScenes, type SkippedScene } from './play/record-scenes.ts';
import { normalizeDataValue } from './play/record-normalize.ts';
import { extraQuietData, ownPart, rawData, settled } from './play/record-data.ts';
import { buildRequest, compactJson, normalizeStep, sendRequest, type RecordSideReply } from './play/record-request.ts';
import { registerProjects } from './play/record-projects.ts';
import { prepareFixture, type FixtureCache } from './play/record-fixtures.ts';
import { calmTemp, hashText, lineDelta } from './play/record-snapshot.ts';
import { createSandbox, hostSceneRoot, pSceneRoot, removeTree, snapshot } from './play/sandbox.ts';

const SCENES = import.meta.dir;

const rawArgs = process.argv.slice(2);
const positional: string[] = [];
let only: RegExp | undefined;
let half: 0 | 1 | undefined;
for (let i = 0; i < rawArgs.length; i += 1) {
  const arg = rawArgs[i];
  if (arg === undefined) continue;
  if (arg === '--only') {
    const value = rawArgs[i + 1];
    if (!value) { console.error('record: --only needs a regexp'); process.exit(2); }
    try { only = new RegExp(value); } catch { console.error('record: bad --only regexp'); process.exit(2); }
    i += 1;
  } else if (arg === '--half') {
    half = rawArgs[i + 1] === '1' ? 1 : 0;
    i += 1;
  } else if (arg.startsWith('--')) { console.error(`record: unknown option ${arg}`); process.exit(2); }
  else positional.push(arg);
}
if (positional.length !== 2) {
  console.error('Usage: bun scenes/record.ts <state.json> cases/git.jsonl [--only regexp]');
  process.exit(2);
}
const statePath = positional[0];
const outPath = positional[1];
if (statePath === undefined || outPath === undefined) process.exit(2);
if (half === undefined) {
  const parts = [0, 1].map((n) => `${outPath}.${n}`);
  const codes = await Promise.all(parts.map((part, n) => spawn([process.execPath, import.meta.path, ...rawArgs.map((arg) => arg === outPath ? part : arg), '--half', String(n)], { stdout: 'inherit', stderr: 'inherit' }).exited));
  if (codes.some((code) => code !== 0)) process.exit(1);
  const [first = [], second = []] = parts.map((part) => readFileSync(part, 'utf8').trimEnd().split('\n'));
  const headValue: Json = parseJson(first[0] ?? '{}');
  const otherValue: Json = parseJson(second[0] ?? '{}');
  if (!isObject(headValue) || !isObject(otherValue)) throw new Error('record: invalid header');
  const head = headValue;
  const other = otherValue;
  const headFixtures = head.fixtures;
  const otherFixtures = other.fixtures;
  if (!isObject(headFixtures) || !isObject(otherFixtures)) throw new Error('record: invalid header fixtures');
  Object.assign(headFixtures, otherFixtures);
  const headSkipped = Array.isArray(head.skipped) ? head.skipped : [];
  const otherSkipped = Array.isArray(other.skipped) ? other.skipped : [];
  const skippedMap = new Map<string, Json>();
  for (const item of [...headSkipped, ...otherSkipped]) {
    if (!isObject(item) || typeof item.scene !== 'string') continue;
    skippedMap.set(item.scene, item);
  }
  head.skipped = [...skippedMap.values()];
  writeFileSync(outPath, `${[JSON.stringify(head), ...first.slice(1), ...second.slice(1)].join('\n')}\n`);
  for (const part of parts) rmSync(part);
  process.exit(0);
}

const parseServer = (value: Json | undefined): Server => {
  if (!isObject(value)) throw new Error('record: server must be an object');
  const name = value.name;
  const dir = value.dir;
  const url = value.url;
  const cookie = value.cookie;
  const stub = value.stub;
  if (typeof name !== 'string' || typeof dir !== 'string' || typeof url !== 'string' || typeof cookie !== 'string' || typeof stub !== 'string') {
    throw new Error('record: server needs name, dir, url, cookie and stub');
  }
  const server: Server = { name, dir, url, cookie, stub, hook: typeof value.hook === 'string' ? value.hook : '' };
  if (typeof value.open === 'boolean') server.open = value.open;
  if (typeof value.openCookie === 'string') server.openCookie = value.openCookie;
  if (typeof value.world === 'string') server.world = value.world;
  return server;
};

const stateValue: Json = parseJson(readFileSync(statePath, 'utf8'));
const stateServers = isObject(stateValue) && Array.isArray(stateValue.servers) ? stateValue.servers : [];
const selectedServer = stateServers.find((item) => isObject(item) && item.name === (half === 0 ? 'a' : 'b'));
if (!selectedServer) { console.error('record: no old server a or b in state'); process.exit(2); }
const server = parseServer(selectedServer);
const sandbox = createSandbox(SCENES, { scratchPrefix: 'parity-record-', timeoutLabel: 'record' });

const { baseScenes, canon } = await loadModules(SCENES);
const allScenes: Scene[] = [...baseScenes.values(), ...selectedDerivedScenes(canon)];
const { recordable, skipped } = recordableScenes(allScenes, only);

const fixtureInfo: FixtureCache = new Map();
const headerSettings = await registerProjects(server, recordable);
await Bun.sleep(200);
const outputScenes: JsonObject[] = [];
const skippedExtra: SkippedScene[] = [];
let totalRequests = 0;
for (const [index, scene] of recordable.entries()) {
  if (index % 2 !== half) continue;
  if (scene.live) { skippedExtra.push({ scene: scene.id, why: 'answered by OpenCode' }); continue; }
  await fetch(server.stub);
  let info;
  try { info = await prepareFixture(sandbox, server, scene.repo, scene.id, fixtureInfo); }
  catch (error) { skippedExtra.push({ scene: scene.id, why: `fixture failed: ${error instanceof Error ? error.message : String(error)}` }); continue; }
  const hostSafe = !info.rebuild;
  for (const left of ['data/git-identities.json', 'home/.local/share/opencode/worktree']) rmSync(path.join(server.dir, left), { recursive: true, force: true });
  const vars: Vars = {};
  vars.repo = pSceneRoot(scene.id) + '/repo';
  vars.root = pSceneRoot(scene.id);
  vars.remote = pSceneRoot(scene.id) + '/remote.git';
  const keep: Vars = {};
  let prevSnap = await snapshot(sandbox, server, scene.id, hostSafe, calmTemp);
  let prevHash = hashText(prevSnap);
  const marks = walk(path.join(server.dir, 'data'));
  const before = new Map([...marks.keys()].filter((name) => !extraQuietData.has(name)).map((name) => [name, rawData(server, name)]));
  const stepsOut: JsonObject[] = [];
  try {
    for (const rawStep of inOrder(scene.steps)) {
      const step = expandStep(rawStep, vars);
      let reply: RecordSideReply | undefined;
      let stepJson: JsonObject = {};
      if (step.sh !== undefined) {
        stepJson = { sh: rawStep.sh ?? step.sh };
        await sandbox.runBwrap(server, { cwd: pSceneRoot(scene.id) + '/repo', shell: step.sh, timeoutMs: 30_000 });
      } else {
        const built = buildRequest(server, step);
        const pathname = built.target.split('?')[0] ?? '/';
        stepJson = normalizeStep(rawStep);
        if (step.until) {
          const began = Date.now();
          for (;;) {
            reply = await sendRequest(server, step);
            totalRequests += 1;
            if (fieldMatches(reply.raw, step.until) || Date.now() - began > 20_000) break;
            await Bun.sleep(100);
          }
        } else {
          reply = await sendRequest(server, step);
          totalRequests += 1;
        }
        stepJson.status = reply.status;
        stepJson.replyType = reply.type;
        if (/\/archives(\?|$)/.test(pathname) && !reply.text) {
          const replaced: Json = JSON.parse(JSON.stringify(reply.body, (key, item) => key === 'commit' && /^[0-9a-f]{40}$/.test(String(item)) ? '<commit>' : item));
          reply.body = replaced;
        }
        if (reply.text) stepJson.text = reply.body;
        else stepJson.json = compactJson(reply.body, 8192);
        if (rawStep.keep) {
          for (const [name, field] of Object.entries(rawStep.keep)) {
            const kept = keepValue(fieldValue(reply.raw, field));
            keep[name] = kept;
            vars[name] = kept;
          }
        }
      }
      await settled(server);
      const afterSnap = await snapshot(sandbox, server, scene.id, hostSafe, calmTemp);
      const afterHash = hashText(afterSnap);
      if (afterHash !== prevHash) {
        stepJson.snap = { h: afterHash, d: lineDelta(prevSnap, afterSnap) };
        prevSnap = afterSnap;
        prevHash = afterHash;
      }
      stepsOut.push(stepJson);
    }
  } finally {
    removeTree(hostSceneRoot(server, scene.id));
  }
  const live = stepsOut.find((step) => /"The stand-in takes no writes"|"sessionsHeld"/.test(JSON.stringify(step.json ?? '')));
  if (live) { skippedExtra.push({ scene: scene.id, why: 'answered by OpenCode' }); continue; }
  const sceneJson: JsonObject = { id: scene.id, repo: scene.repo, steps: stepsOut };
  const data: JsonObject = {};
  const now = walk(path.join(server.dir, 'data'));
  for (const [name, mark] of now) {
    if (marks.get(name) === mark || extraQuietData.has(name)) continue;
    const value = rawData(server, name);
    if (value !== undefined) data[name] = compactJson(normalizeDataValue(name, ownPart(before.get(name), value), server), 1500);
  }
  for (const name of marks.keys()) if (!now.has(name) && !extraQuietData.has(name)) data[name] = '<removed>';
  if (Object.keys(data).length > 0) sceneJson.data = data;
  if (JSON.stringify(sceneJson).includes('<random-name>')) for (const step of stepsOut) delete step.snap;
  if (scene.open === false) sceneJson.open = false;
  outputScenes.push(sceneJson);
}
const fixturesOut: JsonObject = {};
for (const [name, info] of fixtureInfo.entries()) fixturesOut[name] = info.rebuild;
const header = {
  group: 'git',
  old: 'packages/web at ee5b826bb2',
  root: '/p',
  settingsGz: gzipSync(Buffer.from(headerSettings)).toString('base64'),
  fixtures: fixturesOut,
  skipped: [...skipped, ...skippedExtra],
};
mkdirSync(path.dirname(path.resolve(outPath)), { recursive: true });
const lines = [JSON.stringify(header), ...outputScenes.map((scene) => JSON.stringify(scene))];
writeFileSync(outPath, `${lines.join('\n')}\n`);
console.log(`recorded ${outputScenes.length} scenes, ${totalRequests} requests, ${skipped.length + skippedExtra.length} skipped, ${Math.round(readFileSync(outPath).length / 1024)} KiB`);
for (const item of [...skipped, ...skippedExtra]) console.log(`  skipped ${item.scene}: ${item.why}`);
removeTree(path.join(server.dir, 's'));
sandbox.cleanup();
