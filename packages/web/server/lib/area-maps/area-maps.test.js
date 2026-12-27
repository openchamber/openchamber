import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, renameSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { acceptInput } from '../agent-tool/accepted-input.js';
import { createOpenChamberControlService } from '../openchamber-control/service.js';
import { openOrchestrator } from '../orchestrator/database.js';
import { createPoolRuntime } from '../pools/runtime.js';
import { createAreaMaps } from './runtime.js';

let base;
let repo;
let dataDir;
let maps;
const git = (...args) => execFileSync('git', ['-C', repo, '-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { encoding: 'utf8' }).trim();
const put = (path, text) => writeFileSync(join(repo, path), text);
const commit = (message) => { git('add', '-A'); git('commit', '-qm', message); return git('rev-parse', 'HEAD'); };
const files = [{ path: 'chat/Composer.tsx', what: 'draws the composer' }, { path: 'chat/drafts [1].ts', what: 'saves drafts' }];
const whole = { title: 'Composer', files, rules: [{ text: 'Keep drafts on the server', source: 'chat/RULES.md' }], run: 'bun test chat', traps: ['Enter fires twice'] };

beforeEach(() => {
  base = realpathSync(mkdtempSync(join(tmpdir(), 'area-maps-')));
  repo = join(base, 'repo');
  dataDir = join(base, 'data');
  mkdirSync(join(repo, 'chat'), { recursive: true });
  git('init', '-q');
  put('chat/Composer.tsx', 'one');
  put('chat/drafts [1].ts', 'one');
  put('other.ts', 'one');
  commit('first');
  maps = createAreaMaps({ dataDir });
});
afterEach(() => {
  maps.close();
  rmSync(base, { recursive: true, force: true });
});

it('shares one map between the checkout and its worktrees and names the files that changed', async () => {
  const written = await maps.write(repo, 'composer', whole);
  expect(written).toMatchObject({ files: 2, commit: git('rev-parse', 'HEAD'), freshness: { state: 'fresh' } });
  const worktree = join(base, 'worktree');
  git('worktree', 'add', '-q', '-b', 'side', worktree);
  expect(await maps.read(worktree, 'composer')).toMatchObject({ title: 'Composer', project: repo, freshness: { state: 'fresh' } });
  put('other.ts', 'two');
  commit('unrelated');
  expect((await maps.list(repo)).maps[0].freshness).toEqual({ state: 'fresh' });
  put('chat/drafts [1].ts', 'two');
  commit('drafts');
  expect((await maps.list(repo)).maps[0].freshness).toEqual({ state: 'changed', files: ['chat/drafts [1].ts'] });
  expect((await maps.attach(repo, ['composer'])).text).toContain('Changed since this map was written: chat/drafts [1].ts. Check these files');
  expect((await maps.attach(worktree, ['composer'])).text).not.toContain('Changed since');
});

it('marks a map checked only when the write covers every changed file', async () => {
  await maps.write(repo, 'composer', whole);
  put('chat/Composer.tsx', 'two');
  renameSync(join(repo, 'chat/drafts [1].ts'), join(repo, 'chat/saved.ts'));
  const head = commit('both');
  const partial = await maps.write(repo, 'composer', { files: [{ path: 'chat/Composer.tsx', what: 'draws and sends' }] });
  expect(partial.commit).not.toBe(head);
  expect(partial.freshness).toEqual({ state: 'changed', files: ['chat/Composer.tsx', 'chat/drafts [1].ts'] });
  expect(await maps.write(repo, 'composer', { traps: ['One'] })).toMatchObject({ freshness: { state: 'changed' }, files: 2 });
  const full = await maps.write(repo, 'composer', { files: [
    { path: join(repo, 'chat/Composer.tsx'), what: 'draws and sends' }, { path: 'chat/drafts [1].ts', remove: true }, { path: './chat/saved.ts', what: 'saves drafts' },
  ] });
  expect(full).toMatchObject({ commit: head, freshness: { state: 'fresh' }, files: 2 });
  expect(await maps.read(repo, 'composer')).toMatchObject({ rules: whole.rules, traps: ['One'], files: [{ path: 'chat/Composer.tsx' }, { path: 'chat/saved.ts' }] });
});

it('never calls a map fresh when git cannot compare it', async () => {
  await maps.write(repo, 'composer', whole);
  maps.close();
  const broken = (fails) => createAreaMaps({ dataDir, runGit: async (directory, args) => {
    if (fails(args[0])) throw new Error('git is gone');
    return { success: true, stdout: execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8' }) };
  } });
  maps = broken((command) => command === 'diff');
  expect((await maps.list(repo)).maps[0].freshness).toEqual({ state: 'unknown' });
  expect((await maps.attach(repo, ['composer'])).text).toContain('Freshness unknown');
  maps.close();
  maps = broken(() => true);
  for (const call of [maps.list(repo), maps.attach(repo, ['composer']), maps.write(repo, 'composer', whole)]) await expect(call).rejects.toThrow(/Git could not read/);
  maps.close();
  maps = createAreaMaps({ dataDir });
  const plain = join(base, 'plain');
  mkdirSync(plain);
  writeFileSync(join(plain, 'notes.md'), 'x');
  const written = await maps.write(plain, 'notes', { title: 'Notes', files: [{ path: 'notes.md', what: 'notes' }] });
  expect(written).toMatchObject({ commit: null, freshness: { state: 'unknown' } });
});

it('saves only paths git can compare', async () => {
  put('.gitignore', 'secret.env');
  put('secret.env', 'x');
  const one = (path) => maps.write(repo, 'composer', { title: 'Composer', files: [{ path, what: 'x' }] });
  for (const path of ['secret.env', 'chat/composer.tsx', '.', 'chat/../../data']) await expect(one(path)).rejects.toThrow(/Nothing was saved|outside the repository/);
  await one('chat/..//chat/./Composer.tsx');
  expect((await maps.read(repo, 'composer')).files[0].path).toBe('chat/Composer.tsx');
});

it('recovers a map whose commit is gone once every file was sent again', async () => {
  await maps.write(repo, 'composer', whole);
  const db = openOrchestrator(dataDir);
  db.run("UPDATE area_maps SET body=json_set(body,'$.commit',?)", ['a'.repeat(40)]);
  db.close();
  expect(await maps.write(repo, 'composer', { files: [files[0]] })).toMatchObject({ freshness: { state: 'unknown' }, note: expect.stringContaining('commit:"HEAD"') });
  expect(await maps.write(repo, 'composer', { files })).toMatchObject({ freshness: { state: 'fresh' } });
});

it('says who checked a map and never lets a writer do it', async () => {
  const author = { session: 'ses_author', model: 'a/light' };
  const checker = { session: 'ses_checker', model: 'b/strong' };
  const shown = async () => (await maps.attach(repo, ['composer'])).text;
  const checkId = async () => (await maps.read(repo, 'composer')).checkId;
  await maps.write(repo, 'composer', whole, author);
  expect(await shown()).toContain('Unchecked');
  await expect(maps.write(repo, 'composer', { checked: await checkId() }, author)).rejects.toThrow(/another agent/);
  await expect(maps.write(repo, 'composer', { ...whole, replace: true, checked: await checkId() }, checker)).rejects.toThrow(/replace/);
  put('chat/Composer.tsx', 'two');
  const head = commit('composer');
  expect(await maps.write(repo, 'composer', { traps: ['Two'], checked: await checkId() }, checker)).toMatchObject({ freshness: { state: 'fresh' }, checked: { by: 'ses_checker', commit: head, edited: false } });
  expect(await shown()).toContain(`Checked against the code of commit ${head.slice(0, 10)} by another agent (b/strong).`);
  await maps.write(repo, 'composer', { commit: 'HEAD' }, author);
  expect((await maps.list(repo)).maps[0].checked).toMatchObject({ edited: false });
  await maps.write(repo, 'composer', { traps: ['Three'] }, author);
  expect(await shown()).toContain('Parts were edited since');
  await maps.write(repo, 'composer', { ...whole, replace: true }, checker);
  expect(await shown()).toContain('Unchecked');
  await expect(maps.write(repo, 'composer', { checked: await checkId() }, checker)).rejects.toThrow(/another agent/);
});

it('a check covers only what the checker read', async () => {
  const checker = { session: 'ses_checker' };
  const checkId = async () => (await maps.read(repo, 'composer')).checkId;
  await maps.write(repo, 'composer', whole, { session: 'ses_author' });
  const old = await checkId();
  await maps.write(repo, 'composer', { traps: ['Not read by the checker'] }, { session: 'ses_other' });
  await expect(maps.write(repo, 'composer', { checked: old }, checker)).rejects.toThrow(/changed after you read it/);
  await expect(maps.write(repo, 'composer', { checked: await checkId() }, { session: 'ses_other' })).rejects.toThrow(/another agent/);

  const read = await checkId();
  put('chat/Composer.tsx', 'landed during the check');
  commit('landed');
  expect(await maps.write(repo, 'composer', { checked: read }, checker)).toMatchObject({ freshness: { state: 'changed' }, checked: { commit: read.split('.')[1] } });

  await maps.learn(repo, ['composer'], { wrong: ['Composer does not send'] }, 'squad/a');
  await expect(maps.write(repo, 'composer', { checked: await checkId() }, checker)).rejects.toThrow(/corrections/);
  await maps.write(repo, 'composer', { traps: ['It does not send'], checked: await checkId() }, checker);
  expect((await maps.read(repo, 'composer')).corrections).toEqual([]);
  await expect(maps.write(repo, 'composer', { checked: `${(await checkId()).split('.')[0]}.none` }, checker)).rejects.toThrow(/Read it again/);
});

it('asks which of several maps a correction is about', async () => {
  await maps.write(repo, 'composer', whole);
  await expect(maps.learn(repo, ['composer', 'other'], { wrong: ['x'] }, 's')).rejects.toThrow(/one of composer, other/);
});

it('keeps corrections for the next worker and folds them in on the next write', async () => {
  await maps.write(repo, 'composer', whole);
  await maps.learn(repo, ['composer'], { missing: Array.from({ length: 20 }, (_, i) => `gap ${i} ${'x'.repeat(480)}`) }, 'squad/a');
  await maps.learn(repo, ['composer'], { wrong: ['Composer does not send', 'gap 0'], missing: [] }, 'squad/b');
  const { corrections } = await maps.read(repo, 'composer');
  expect(corrections).toHaveLength(20);
  expect(corrections[0]).toMatchObject({ kind: 'wrong', text: 'Composer does not send', source: 'squad/b' });
  const { text } = await maps.attach(repo, ['composer']);
  expect(text).toContain('- wrong: Composer does not send');
  expect(text).toMatch(/\d+ more: map\.read/);
  expect(text.slice(text.indexOf('Area composer')).length).toBeLessThanOrEqual(6000);
  expect(await maps.write(repo, 'composer', { commit: 'HEAD' })).not.toHaveProperty('foldedCorrections');
  expect((await maps.read(repo, 'composer')).corrections).toHaveLength(20);
  expect((await maps.write(repo, 'composer', { traps: ['Two'] })).foldedCorrections).toHaveLength(20);
  expect((await maps.read(repo, 'composer')).corrections).toEqual([]);
  expect(await maps.learn(repo, ['gone'], { missing: ['x'] }, 's')).toContain('Known areas: composer');
});

it('refuses a map that cannot help and saves nothing', async () => {
  await expect(maps.write(repo, 'composer', { ...whole, files: [{ path: 'chat/Gone.tsx', what: 'gone' }] })).rejects.toThrow(/No such file.*chat\/Gone\.tsx/);
  await expect(maps.write(repo, 'composer', { ...whole, files: [{ path: '../secret', what: 'x' }] })).rejects.toThrow(/outside the repository/);
  await expect(maps.write(repo, 'composer', { ...whole, traps: ['x'.repeat(5000)] })).rejects.toThrow(/largest part is traps/);
  await expect(maps.write(repo, 'composer', { traps: ['x'] })).rejects.toThrow(/needs title and files/);
  await expect(maps.read(repo, 'composer')).rejects.toThrow(/no area maps yet/);
});

it('adds the map tables to a version 9 store without touching its squads', () => {
  const db = openOrchestrator(dataDir);
  db.exec('DROP TABLE board_marks; DROP TABLE area_maps; DROP TABLE area_map_sessions; ' +
    'DROP TABLE landing_records; DROP TABLE landing_projects; DROP TABLE landing_copies; DROP TABLE landing_lease; DROP TABLE landing_limits; DROP TABLE budget_items; DROP TABLE budget_projects; DROP TABLE budget_days; DROP TABLE budget_sessions; PRAGMA user_version=9');
  db.run('INSERT INTO pools VALUES(?,?,?,?,?)', ['pool_1', 'owner', 0, '{}', '{}']);
  db.close();
  const upgraded = openOrchestrator(dataDir);
  expect(upgraded.get('PRAGMA user_version').user_version).toBe(13);
  expect(upgraded.get('SELECT id FROM pools').id).toBe('pool_1');
  expect(upgraded.all('SELECT * FROM area_maps')).toEqual([]);
  upgraded.close();
});

function control(sessions) {
  const created = vi.fn(async () => ({ sessionId: 'ses_child', directory: repo, promptDispatched: true }));
  const service = createOpenChamberControlService({
    poolRuntime: { areaMaps: maps, executeAction: vi.fn(), readCaller: async (id) => ({ id, location: { directory: repo }, ...sessions[id] }) },
    sessionService: { create: created },
    updateSessionMetadata: async (id, update) => ({ changed: Boolean(update(sessions[id].metadata)) }),
    createClient: () => ({ session: { get: async ({ sessionID }) => sessions[sessionID] }, message: { list: async () => ({ data: [] }) } }),
    buildOpenCodeUrl: () => 'http://127.0.0.1', getOpenCodeAuthHeaders: () => ({}),
  });
  const run = (action, input, contextSessionId) => service.execute(action, acceptInput(action, input).input, repo, { contextSessionId });
  return { run, created };
}

it('starts an ownWork session with its map and keeps what its report says the map lacked', async () => {
  const lead = { metadata: { openchamber: { lead: { at: 1 } } } };
  const { run, created } = control({
    ses_lead: lead, ses_plain: { metadata: {} }, ses_sub: { ...lead, parentID: 'ses_lead' },
    ses_child: { model: { providerID: 'b', id: 'strong' }, metadata: { openchamber: { kind: 'operator-child', parentID: 'ses_lead' } } },
    ses_far: { metadata: { openchamber: { kind: 'operator-child', remoteOwner: { hub: 'h', hubLabel: 'Mac', sessionId: 'ses_lead' } } } },
  });
  const flat = { area: 'composer', title: 'Composer', files: ['chat/Composer.tsx: draws the composer'], traps: 'Enter fires twice' };
  for (const id of ['ses_plain', 'ses_sub']) await expect(run('map.write', flat, id)).rejects.toMatchObject({ statusCode: 403 });
  await expect(run('map.read', { area: 'composer' }, 'ses_far')).rejects.toThrow(/final report/);
  await expect(run('map.write', { area: 'composer', map: { titel: 'x' } }, 'ses_lead')).rejects.toThrow(/map\.titel is not a field.*Example/);
  expect(await run('map.write', flat, 'ses_lead')).toMatchObject({ area: 'composer', files: 1, traps: 1 });

  await expect(run('map.write', { area: 'composer', checked: true }, 'ses_lead')).rejects.toThrow(/checkId/);
  const { checkId } = await run('map.read', { area: 'composer' }, 'ses_child');
  await expect(run('map.write', { area: 'composer', checked: checkId }, 'ses_lead')).rejects.toMatchObject({ statusCode: 409 });
  expect(await run('map.write', { area: 'composer', checked: checkId }, 'ses_child')).toMatchObject({ checked: { by: 'ses_child', model: 'b/strong' } });

  const start = { prompt: 'Fix paste', ownWork: true, returnResult: false };
  await expect(run('session.create', { ...start, area: 'typo' }, 'ses_lead')).rejects.toThrow(/No map of area "typo".*Known areas: composer/);
  await expect(run('session.create', { prompt: 'Fix', area: 'composer' }, 'ses_lead')).rejects.toThrow(/ownWork/);
  expect(created).not.toHaveBeenCalled();
  await run('session.create', { ...start, area: 'composer' }, 'ses_lead');
  const { prompt, area } = created.mock.calls[0][0];
  expect(prompt).toMatch(/^Fix paste\n\nMap of your area[\s\S]*- chat\/Composer\.tsx: draws the composer/);
  expect(area).toBeUndefined();
  expect(prompt).not.toContain('Freshness unknown');
  await run('session.create', { ...start, area: 'composer', worktree: 'paste' }, 'ses_lead');
  expect(created.mock.calls[1][0].prompt).toContain('Freshness unknown');

  const report = { state: 'done', summary: 'Fixed' };
  await expect(run('report.send', { ...report, map: { lacked: ['x'] } }, 'ses_child')).rejects.toThrow(/map\.lacked is not a field/);
  expect(await run('report.send', { ...report, map: { missing: 'where paste lives' } }, 'ses_child')).toMatchObject({ accepted: true, state: 'done' });
  expect((await run('map.read', { area: 'composer' }, 'ses_child')).corrections).toMatchObject([{ kind: 'missing', text: 'where paste lives', source: 'ses_child' }]);
});

it('gives a squad worker the map and only the facts about its area', async () => {
  await maps.write(repo, 'composer', whole);
  const started = [];
  const pools = createPoolRuntime({
    dataDir, areaMaps: maps, changed() {}, machines: () => null, enabled: async () => true, ownerDirectory: async () => repo, postSynthetic: async () => {},
    local: {
      runsCommand: async () => false, readUsage: async () => null, sessionGone: async () => false,
      start: async ({ text, onSession, onPrompt }) => {
        const id = `ses_${started.length}`;
        started.push({ id, text });
        onSession(id);
        onPrompt(null);
        return new Promise(() => {});
      },
    },
  });
  const squad = { goal: 'Fix', approvedModels: ['a/b'], limit: 4 };
  try {
    await expect(pools.executeAction('squad.create', { squad: { ...squad, tasks: [{ key: 'one', brief: 'x', area: 'typo' }] } }, 'ses_owner')).rejects.toThrow(/Known areas: composer/);
    const { squadId } = await pools.executeAction('squad.create', { squad: { ...squad, tasks: [{ key: 'first', brief: 'Look' }] } }, 'ses_owner');
    await vi.waitFor(() => expect(started).toHaveLength(1));
    await pools.executeAction('squad.knowledge', { squadId, squad: { knowledge: ['Composer.tsx reads the keymap', 'The gate needs bun', 'Other.ts is generated'] } }, 'ses_owner');
    const tasks = [{ key: 'fix', brief: 'Fix paste', area: 'composer' }];
    await expect(pools.executeAction('squad.enqueue', { squadId, squad: { tasks: [{ ...tasks[0], area: ['composer', 'typo'] }] } }, 'ses_owner')).rejects.toThrow(/"typo"/);
    await pools.executeAction('squad.enqueue', { squadId, squad: { tasks } }, 'ses_owner');
    await pools.executeAction('squad.enqueue', { squadId, squad: { tasks } }, 'ses_owner');
    await vi.waitFor(() => expect(started).toHaveLength(2));
    const { text, id } = started[1];
    expect(text).toContain('Area composer: Composer');
    expect(text).toContain('Composer.tsx reads the keymap');
    expect(text).not.toContain('The gate needs bun');
    expect(text).toContain('updates from after:3');
    const fence = /[0-9a-f]{8}-[0-9a-f-]{27}/;
    const store = openOrchestrator(dataDir);
    const body = JSON.parse(store.get('SELECT body FROM pools').body);
    store.close();
    const { attempt } = body.tasks.find((task) => task.key === 'fix');
    expect(attempt.fence).toMatch(fence);
    const send = (report) => pools.executeAction('report.send', { squadId, poolFence: attempt.fence, squad: report }, id);
    await expect(send({ state: 'progress', summary: 'Half', map: { wrong: ['x'] } })).rejects.toThrow(/Remove map/);
    expect(await send({ state: 'done', summary: 'Fixed', evidence: ['test'], map: { wrong: ['drafts live elsewhere'] } })).toEqual({ accepted: true });
    await vi.waitFor(async () => expect((await maps.read(repo, 'composer')).corrections).toMatchObject([{ kind: 'wrong', text: 'drafts live elsewhere', source: `${squadId}/fix` }]));
  } finally {
    pools.shutdown();
  }
});

it('keeps other squads going while git hangs on one map and keeps the order inside a squad', async () => {
  const started = [];
  let release;
  const slow = { assertKnown: async () => {}, close() {}, attach: () => new Promise((resolve) => { release = () => resolve({ text: 'MAP TEXT', terms: [] }); }) };
  const pools = createPoolRuntime({
    dataDir, areaMaps: slow, changed() {}, machines: () => null, enabled: async () => true, ownerDirectory: async () => repo, postSynthetic: async () => {},
    local: { runsCommand: async () => false, readUsage: async () => null, sessionGone: async () => false,
      start: async ({ text }) => { started.push(text); return new Promise(() => {}); } },
  });
  const create = (tasks) => pools.executeAction('squad.create', { squad: { goal: 'Fix', approvedModels: ['a/b'], limit: 1, tasks } }, 'ses_owner');
  try {
    await create([{ key: 'mapped', brief: 'Mapped work', area: 'composer' }, { key: 'later', brief: 'Later work' }]);
    await vi.waitFor(() => expect(release).toBeTypeOf('function'));
    await create([{ key: 'free', brief: 'Free work' }]);
    await vi.waitFor(() => expect(started).toHaveLength(1));
    expect(started[0]).toContain('Free work');
    release();
    await vi.waitFor(() => expect(started).toHaveLength(2));
    expect(started[1]).toContain('Task mapped');
    expect(started[1]).toContain('MAP TEXT');
  } finally {
    pools.shutdown();
  }
});
