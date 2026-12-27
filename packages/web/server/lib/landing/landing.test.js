import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OpenChamberControlError } from '../openchamber-control/error.js';
import { readWorkflowProcessStart } from '../workflows/process-owner.js';
import { createLandingRuntime } from './runtime.js';
import { createLandingStore } from './store.js';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const LEAD = 'ses_lead';

let root;
let repo;
let dataDir;
let clock;
let open;
let posts;
let notes;
let runs;
let sessions;
let reports;
let busy;
let archived;
let squads;
let store;
let cardsOff;
let boardOf;
let collects;

const git = (directory, ...args) => execFileSync('git', ['-C', directory, ...args], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] }).trim();
const write = (directory, name, text) => fs.writeFileSync(path.join(directory, name), text);
const tip = () => git(repo, 'rev-parse', 'work');
const logOf = () => git(repo, 'log', '--format=%s', 'work').split('\n');
const until = (check) => vi.waitFor(() => expect(check()).toBeTruthy(), { timeout: 10_000, interval: 25 });

const server = () => {
  const runtime = createLandingRuntime({
    dataDir,
    approval: {
      propose: async ({ script }, { sessionId }) => {
        if (cardsOff) throw new OpenChamberControlError('Workflows are turned off in OpenChamber settings', 403);
        const runId = `wf_${runs.size + 1}`;
        runs.set(runId, { attempt: 0, state: 'awaiting-approval', script, sessionId });
        return { runId };
      },
      status: async ({ runId }) => {
        if (!runs.has(runId)) throw new OpenChamberControlError('gone', 404);
        return runs.get(runId);
      },
      withdraw: async ({ runId }) => Object.assign(runs.get(runId), { state: 'declined' }),
    },
    squads: () => squads,
    leads: () => [LEAD],
    boardItems: async () => boardOf,
    note: async (owner, note) => { if (!collects) return false; notes.push({ owner, ...note }); return true; },
    post: async (to, message) => { posts.push({ to, ...message }); },
    archiveState: async (id) => (archived.has(id) ? 'archived' : 'active'),
    directoryOf: async () => repo,
    environment: () => ({ ...process.env }),
    sessions: () => sessions,
    busy: async () => busy,
    readReport: async ({ id }) => reports.get(id) ?? null,
    now: () => clock,
  });
  open.push(runtime);
  return runtime;
};

const copyOf = (name, base = 'work') => {
  const directory = path.join(root, name);
  git(repo, 'worktree', 'add', '-q', '-b', name, directory, base);
  return directory;
};
const turnOn = async (runtime, landing) => {
  const { runId } = await runtime.execute(LEAD, { landing: { branch: 'work', ...landing } });
  Object.assign(runs.get(runId), { attempt: 1, state: 'running' });
  await runtime.tick();
};
const submitter = (item, directory) => ({ item, owner: LEAD, worker: item, title: `Work of ${item}`, directory });
const submit = async (runtime, item, land) => {
  const prepared = await runtime.prepare(land, submitter(item, land.directory));
  runtime.insert(prepared);
  return prepared;
};
const script = (name, text) => {
  fs.writeFileSync(path.join(root, name), `#!/bin/sh\n${text}\n`, { mode: 0o755 });
  return path.join(root, name);
};
const last = (item) => store.ofItem(item).at(-1);

beforeEach(() => {
  boardOf = { items: [], unread: [], complete: true };
  collects = true;
  root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'landing-')));
  repo = path.join(root, 'project');
  dataDir = path.join(root, 'data');
  fs.mkdirSync(repo);
  fs.mkdirSync(dataDir);
  git(repo, 'init', '-q', '-b', 'main');
  git(repo, 'config', 'user.name', 'Author');
  git(repo, 'config', 'user.email', 'author@example.com');
  write(repo, 'a.txt', 'one\n');
  write(repo, 'b.txt', 'one\n');
  git(repo, 'add', '.');
  git(repo, 'commit', '-qm', 'first');
  git(repo, 'branch', 'work');
  clock = Date.now();
  cardsOff = false;
  open = [];
  posts = [];
  notes = [];
  runs = new Map();
  sessions = [];
  reports = new Map();
  busy = new Set();
  archived = new Set();
  squads = { gate: () => 'go', release: vi.fn(), returnTask: vi.fn(() => true), finishedTasks: () => [] };
  store = createLandingStore(dataDir);
});

afterEach(async () => {
  await Promise.all(open.map((runtime) => runtime.stop()));
  store.close();
  fs.rmSync(root, { recursive: true, force: true });
});

describe('turning landing on', () => {
  it('refuses work until the user approved the card, and shows them every setting', async () => {
    const runtime = server();
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    const land = { directory, message: 'fix: a' };
    await expect(submit(runtime, 'ses_one', land)).rejects.toThrow(/user has not turned landing on/);
    const { runId, landing } = await runtime.execute(LEAD, { landing: { branch: 'work', proof: 'test -f a.txt', minutes: 7 } });
    expect(landing).toContain('It is not on yet');
    for (const shown of ['work', 'test -f a.txt', 'up to 7 minutes', repo, 'nothing is pushed']) expect(runs.get(runId).script).toContain(shown);
    await expect(submit(runtime, 'ses_one', land)).rejects.toThrow(/user has not turned landing on/);
    await runtime.execute(LEAD, { landing: { branch: 'work', proof: 'true' } });
    expect(runs.get(runId).state).toBe('declined');
    await expect(submit(runtime, 'ses_one', land)).rejects.toThrow(/user has not turned landing on/);
    Object.assign(runs.get('wf_2'), { attempt: 1, state: 'completed' });
    await expect(submit(runtime, 'ses_one', land)).resolves.toMatchObject({ repeated: false });
  });

  it('keeps the approved setting while another waits, and an agent can turn it off', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    await runtime.execute(LEAD, { landing: { branch: 'work', proof: 'false' } });
    const { landing } = await runtime.execute(LEAD, {});
    expect(landing).toContain('checks them with "true"');
    expect(landing).toContain('Waits for the user');
    await runtime.execute(LEAD, { landing: { off: true } });
    expect((await runtime.execute(LEAD, {})).landing).toContain('Landing is off');
    expect(runs.get('wf_2').state).toBe('declined');
  });

  it('says on the card that the own command of a project may push', async () => {
    const runtime = server();
    const { runId } = await runtime.execute(LEAD, { landing: { branch: 'work', command: 'sh land.sh', minutes: 1 } });
    expect(runs.get(runId).script).toContain('can also push them, for example to GitHub');
    expect(runs.get(runId).script).not.toContain('nothing is pushed');
  });

  it('names the switch when workflows are off, and keeps nothing waiting', async () => {
    const runtime = server();
    cardsOff = true;
    await expect(runtime.execute(LEAD, { landing: { branch: 'work', proof: 'true' } })).rejects.toThrow(/Workflow tool/);
    expect((await runtime.execute(LEAD, {})).landing).not.toContain('Waits for the user');
  });

  it('forgets a proposal whose card is gone', async () => {
    const runtime = server();
    await runtime.execute(LEAD, { landing: { branch: 'work', proof: 'true' } });
    expect((await runtime.execute(LEAD, {})).landing).toContain('Waits for the user');
    runs.clear();
    expect((await runtime.execute(LEAD, {})).landing).not.toContain('Waits for the user');
  });

  it('refuses a command that would look different on the card', async () => {
    for (const hidden of ['\u202e', '\u200b', '\u2028']) {
      await expect(server().execute(LEAD, { landing: { branch: 'work', proof: `true ${hidden}; false` } })).rejects.toThrow(/invisible/);
    }
  });

  it('names what is wrong with a setting', async () => {
    const runtime = server();
    await expect(runtime.execute(LEAD, { landing: { branch: 'nope' } })).rejects.toThrow(/no local branch nope/);
    await expect(runtime.execute(LEAD, { landing: { branch: 'work', proof: 'a\nb' } })).rejects.toThrow(/proof: Keep it on one line/);
    await expect(runtime.execute(LEAD, { landing: { branch: 'work', prof: 'a' } })).rejects.toThrow(/for example landing:/);
    await expect(runtime.execute(LEAD, { landing: 'work' })).rejects.toThrow(/landing is an object/);
    expect(runs.size).toBe(0);
  });
});

describe('landing with the built-in queue', () => {
  it('lands what the copy held at submit as one commit and leaves the copy alone', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'grep -q two a.txt && test -f new.txt && echo proved' });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    write(directory, 'new.txt', 'new\n');
    git(directory, 'add', 'a.txt');
    const before = [git(directory, 'rev-parse', 'HEAD'), git(directory, 'status', '--porcelain')];
    await submit(runtime, 'ses_one', { directory, message: 'fix: a\n\nWhy it was wrong.' });
    write(directory, 'later.txt', 'later\n');
    await runtime.settledNow();
    expect(last('ses_one')).toMatchObject({ state: 'landed', commit: tip() });
    expect(logOf()).toEqual(['fix: a', 'first']);
    expect(git(repo, 'log', '-1', '--format=%b|%an', 'work')).toBe('Why it was wrong.|Author');
    expect(git(repo, 'ls-tree', '--name-only', 'work').split('\n')).toEqual(['a.txt', 'b.txt', 'new.txt']);
    fs.rmSync(path.join(directory, 'later.txt'));
    expect([git(directory, 'rev-parse', 'HEAD'), git(directory, 'status', '--porcelain')]).toEqual(before);
    await until(() => git(repo, 'for-each-ref', 'refs/openchamber') === '');
    expect(fs.readFileSync(last('ses_one').log, 'utf8')).toContain('proved');
    expect(posts).toEqual([]);
    expect(notes).toEqual([]);
  });

  it('returns a red proof with its log, twice, and then asks the owner', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'echo "expected two"; grep -q two a.txt' });
    const directory = copyOf('one');
    const start = tip();
    for (const attempt of [1, 2, 3]) {
      write(directory, 'a.txt', `wrong ${attempt}\n`);
      await submit(runtime, 'ses_one', { directory, message: 'fix: a' });
      await runtime.settledNow();
      await until(() => posts.length === attempt);
    }
    expect(tip()).toBe(start);
    expect(posts.map(({ to }) => to)).toEqual(['ses_one', 'ses_one', LEAD]);
    expect(posts[0]).toMatchObject({ resume: true, delivery: 'steer' });
    expect(posts[0].text).toContain('ended with exit code 1');
    expect(posts[0].text).toContain('expected two');
    expect(posts[0].text).toContain(last('ses_one').log);
    expect(posts[0].text).toContain(`land:{directory:${JSON.stringify(directory)},message:"fix: a"}`);
    await expect(submit(runtime, 'ses_one', { directory, message: 'fix(chat): keep the draft on a failed send' })).rejects.toThrow(/message of the example/);
    expect(posts[2].text).toContain('needs your decision');
    expect(store.ofItem('ses_one')).toHaveLength(1);
    expect(last('ses_one')).toMatchObject({ state: 'decision', returns: 3 });
    await turnOn(runtime, { proof: 'true' });
    await runtime.execute(LEAD, { item: 'ses_one', decision: 'retry', reason: 'the proof was wrong' });
    await runtime.settledNow();
    expect(last('ses_one').state).toBe('landed');
  });

  it('returns a conflict with the files and never starts the proof', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: `touch ${root}/ran; true` });
    const [one, two] = [copyOf('one'), copyOf('two')];
    write(one, 'a.txt', 'left\n');
    await submit(runtime, 'ses_one', { directory: one, message: 'left' });
    await runtime.settledNow();
    fs.rmSync(path.join(root, 'ran'));
    write(two, 'a.txt', 'right\n');
    await submit(runtime, 'ses_two', { directory: two, message: 'right' });
    await runtime.settledNow();
    await until(() => posts.length === 1);
    expect(posts[0].text).toContain('conflicts with work in a.txt');
    expect(last('ses_two').state).toBe('returned');
    expect(fs.existsSync(path.join(root, 'ran'))).toBe(false);
    expect(logOf()).toEqual(['left', 'first']);
  });

  it('proves two submits one after another, the second on top of the first', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: script('alone', `test ! -e ${root}/busy && touch ${root}/busy && sleep 0.2 && rm ${root}/busy`) });
    const [one, two] = [copyOf('one'), copyOf('two')];
    write(one, 'a.txt', 'two\n');
    write(two, 'b.txt', 'two\n');
    await Promise.all([submit(runtime, 'ses_one', { directory: one, message: 'a' }), submit(runtime, 'ses_two', { directory: two, message: 'b' })]);
    await until(() => last('ses_one').state === 'landed' && last('ses_two').state === 'landed');
    expect(logOf().toSorted()).toEqual(['a', 'b', 'first']);
    expect(git(repo, 'show', 'work:a.txt') + git(repo, 'show', 'work:b.txt')).toBe('twotwo');
  });

  it('proves again when the branch moved meanwhile', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: `echo run >> ${root}/runs; sleep 0.4` });
    const [one, other] = [copyOf('one'), copyOf('other')];
    write(one, 'a.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory: one, message: 'a' });
    await until(() => fs.existsSync(path.join(root, 'runs')));
    write(other, 'b.txt', 'by hand\n');
    git(other, 'commit', '-qam', 'by hand');
    git(repo, 'update-ref', 'refs/heads/work', git(other, 'rev-parse', 'HEAD'));
    await runtime.settledNow();
    expect(fs.readFileSync(path.join(root, 'runs'), 'utf8')).toBe('run\nrun\n');
    expect(logOf()).toEqual(['a', 'by hand', 'first']);
  });

  it('waits for a checkout with changes and moves a clean one with its files', async () => {
    const runtime = server();
    git(repo, 'checkout', '-q', 'work');
    await turnOn(runtime, { proof: 'true' });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    write(repo, 'b.txt', 'mine\n');
    await submit(runtime, 'ses_one', { directory, message: 'a' });
    await runtime.settledNow();
    expect(last('ses_one')).toMatchObject({ state: 'landing', why: expect.stringContaining('1 changed file') });
    expect([logOf(), fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), fs.readFileSync(path.join(repo, 'b.txt'), 'utf8')]).toEqual([['first'], 'one\n', 'mine\n']);
    write(repo, 'b.txt', 'one\n');
    await runtime.tick();
    await runtime.settledNow();
    expect(last('ses_one').state).toBe('landed');
    expect(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8')).toBe('two\n');
    expect(git(repo, 'status', '--porcelain')).toBe('');
  });

  it('never writes over an ignored or untracked file of the checkout, and lands the others meanwhile', async () => {
    write(repo, '.gitignore', 'local.env\n');
    git(repo, 'checkout', '-q', 'work');
    git(repo, 'add', '.');
    git(repo, 'commit', '-qm', 'ignore');
    write(repo, 'local.env', 'mine\n');
    write(repo, 'foo.txt', 'mine\n');
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    const [one, two, three] = ['one', 'two', 'three'].map((name) => copyOf(name));
    write(one, '.gitignore', 'other\n');
    write(one, 'local.env', 'agent\n');
    write(two, 'foo.txt', 'agent\n');
    write(three, 'b.txt', 'two\n');
    for (const [item, directory] of [['ses_one', one], ['ses_two', two], ['ses_three', three]]) await submit(runtime, item, { directory, message: item });
    await until(() => last('ses_three').state === 'landed');
    await runtime.settledNow();
    for (let i = 0; i < 4; i += 1) { await runtime.tick(); await runtime.settledNow(); }
    await until(() => ['ses_one', 'ses_two'].every((item) => last(item).why));
    for (const item of ['ses_one', 'ses_two']) expect(last(item)).toMatchObject({ state: 'landing', runs: 0, why: expect.stringMatching(/overwritten/) });
    expect([fs.readFileSync(path.join(repo, 'local.env'), 'utf8'), fs.readFileSync(path.join(repo, 'foo.txt'), 'utf8')]).toEqual(['mine\n', 'mine\n']);
    fs.rmSync(path.join(repo, 'foo.txt'));
    await runtime.tick();
    await until(() => last('ses_two').state === 'landed');
  });

  it('keeps the record of another worktree whose folder is away', async () => {
    const away = copyOf('away');
    fs.renameSync(away, `${away}-moved`);
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory, message: 'a' });
    await runtime.settledNow();
    expect(last('ses_one').state).toBe('landed');
    fs.rmSync(path.join(dataDir, 'landing/worktrees'), { recursive: true });
    write(directory, 'b.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory, message: 'b' });
    await runtime.settledNow();
    expect(last('ses_one').state).toBe('landed');
    fs.renameSync(`${away}-moved`, away);
    expect(git(away, 'status', '--porcelain')).toBe('');
  });

  it('never lands what the owner dropped, whatever it was doing', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'sleep 0.1' });
    for (const [index, turns] of [0, 5, 50, 200, 500, 1500, 4000].entries()) {
      const directory = copyOf(`drop${index}`, 'main');
      write(directory, `new${index}.txt`, 'two\n');
      await submit(runtime, `ses_${index}`, { directory, message: `drop ${index}` });
      await until(() => last(`ses_${index}`).state === 'proving');
      for (let turn = 0; turn < turns; turn += 1) await new Promise((resolve) => { setImmediate(resolve); });
      const { landing } = await runtime.execute(LEAD, { item: `ses_${index}`, decision: 'drop', reason: 'not needed' });
      await runtime.settledNow();
      expect(landing).toContain('is dropped');
      expect(last(`ses_${index}`).state).toBe('dropped');
    }
    expect(logOf()).toEqual(['first']);
  });

  it('tells a copy that already landed to take the branch in first', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory, message: 'two' });
    await runtime.settledNow();
    for (const text of ['three\n', 'one\n']) {
      write(directory, 'a.txt', text);
      await expect(submit(runtime, 'ses_one', { directory, message: 'again' })).rejects.toThrow(/still starts from before/);
    }
    git(directory, 'commit', '-qam', 'mine', '--allow-empty');
    git(directory, 'merge', '-q', '-X', 'ours', 'work');
    write(directory, 'a.txt', 'three\n');
    await submit(runtime, 'ses_one', { directory, message: 'three' });
    await runtime.settledNow();
    expect(logOf()).toEqual(['three', 'two', 'first']);
    expect(git(repo, 'show', 'work:a.txt')).toBe('three');
  });

  it('stops a proof that runs too long, with everything it started', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: `sleep 300 & echo $! > ${root}/pid; wait`, minutes: 1 });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
    try {
      await submit(runtime, 'ses_one', { directory, message: 'a' });
      await vi.waitFor(() => expect(fs.readFileSync(path.join(root, 'pid'), 'utf8')).toMatch(/\d/), { timeout: 5000 });
      await vi.advanceTimersByTimeAsync(MINUTE);
      await runtime.settledNow();
    } finally {
      vi.useRealTimers();
    }
    const pid = Number(fs.readFileSync(path.join(root, 'pid'), 'utf8'));
    await until(() => { try { process.kill(pid, 0); return false; } catch { return true; } });
    expect(last('ses_one')).toMatchObject({ state: 'returned', why: 'the proof did not finish in 1 minutes' });
  });
});

describe('what a submit refuses', () => {
  it('names the reason for each', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    const directory = copyOf('one');
    const refused = (land, from = directory) => runtime.prepare(land, submitter('ses_one', from)).then(() => 'accepted', ({ message }) => message);
    expect(await refused({ directory, message: 'a' })).toContain('has nothing to land');
    expect(await refused({ directory: root, message: 'a' })).toContain('is not a git copy');
    expect(await refused({ directory: 'one', message: 'a' })).toContain('absolute path');
    expect(await refused({ directory })).toContain('land:{directory');
    write(directory, 'a.txt', 'two\n');
    expect(await refused({ directory, message: 'a', args: ['--pair', 'x'] })).toContain('this project has none');
    const foreign = path.join(root, 'foreign');
    fs.mkdirSync(foreign);
    git(foreign, 'init', '-q');
    expect(await refused({ directory, message: 'a' }, foreign)).toContain('not of the project you work in');
    expect(store.ofItem('ses_one')).toEqual([]);
    expect(git(repo, 'for-each-ref', 'refs/openchamber')).toBe('');
  });

  it('keeps a second submit apart from the one that started landing while it was prepared', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: `test ! -e ${root}/hold || sleep 1` });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    write(root, 'hold', '');
    const first = await runtime.prepare({ directory, message: 'a' }, submitter('ses_one', directory));
    store.write(first.record);
    write(directory, 'b.txt', 'two\n');
    const second = await runtime.prepare({ directory, message: 'b' }, submitter('ses_one', directory));
    await runtime.tick();
    await until(() => last('ses_one').state === 'proving');
    fs.rmSync(path.join(root, 'hold'));
    runtime.insert(second);
    await until(() => store.ofItem('ses_one').every(({ state }) => state === 'landed'));
    expect(logOf()).toEqual(['b', 'a', 'first']);
  });

  it('counts the same submit sent twice once', async () => {
    const runtime = server();
    await turnOn(runtime, {});
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    const land = { directory, message: 'a' };
    await submit(runtime, 'ses_one', land);
    expect((await submit(runtime, 'ses_one', land)).repeated).toBe(true);
    expect(store.ofItem('ses_one')).toHaveLength(1);
  });
});

it('tells the lead once when the last of its work landed, and only when it can see all of it', async () => {
  const runtime = server();
  await turnOn(runtime, { proof: 'true' });
  const later = async () => { clock += HOUR; await runtime.tick(); await runtime.settledNow(); };
  const land = async (name) => {
    const directory = copyOf(name);
    write(directory, `${name}.txt`, 'two\n');
    await submit(runtime, `ses_${name}`, { directory, message: name });
    await runtime.settledNow();
    expect(last(`ses_${name}`).state).toBe('landed');
  };
  await later();
  expect(notes).toHaveLength(0);
  await land('one');
  boardOf = { items: [{ id: 'ses_two', state: 'working', since: null }], unread: [], complete: true };
  await later();
  boardOf = { items: [], unread: ['squads'], complete: true };
  await later();
  boardOf = { items: [], unread: [], complete: false };
  await later();
  boardOf = { items: [{ id: 'ses_plain', state: 'submitted', since: null, resultAt: clock }], unread: [], complete: true };
  await later();
  boardOf = { items: [], unread: [], complete: true };
  sessions = [{ id: 'ses_helper', parentID: LEAD, directory: repo, title: 'Helper', updated: 0 }];
  busy = new Set(['ses_helper']);
  await later();
  expect(notes).toHaveLength(0);
  busy = new Set();
  boardOf = { items: [{ id: 'ses_old', state: 'submitted', since: null }], unread: [], complete: true };
  await later();
  await later();
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ owner: LEAD, squad: 'ses_one', kind: 'landed', text: expect.stringContaining('last of your work landed') });
  collects = false;
  posts = [];
  await land('two');
  await later();
  await later();
  expect(posts.filter(({ to, text }) => to === LEAD && text.includes('last of your work landed'))).toHaveLength(1);
  collects = true;
  await land('three');
  store.write({ ...last('ses_three'), id: 'dropped', item: 'ses_four', state: 'dropped', endedAt: clock + 1 });
  await later();
  expect(notes).toHaveLength(1);
});

it('waits for the lead when there is no proof, and lands once it judged the item', async () => {
  const runtime = server();
  await turnOn(runtime, {});
  const directory = copyOf('one');
  write(directory, 'a.txt', 'two\n');
  await submit(runtime, 'ses_one', { directory, message: 'a' });
  await runtime.settledNow();
  expect(last('ses_one').state).toBe('judge');
  clock += 5 * HOUR;
  await runtime.tick();
  await runtime.settledNow();
  clock += 5 * HOUR;
  await runtime.tick();
  await runtime.settledNow();
  expect(notes).toHaveLength(1);
  expect(notes[0]).toMatchObject({ owner: LEAD, kind: 'limit', text: expect.stringContaining('waits for your judgement for 5 h') });
  runtime.judged(LEAD, ['ses_one']);
  await runtime.settledNow();
  expect(last('ses_one').state).toBe('landed');
});

it('keeps the judgement a worker asked for when it submits again without asking', async () => {
  const runtime = server();
  await turnOn(runtime, { proof: 'grep -q good a.txt' });
  const directory = copyOf('one');
  write(directory, 'a.txt', 'bad\n');
  const land = { directory, message: 'a' };
  expect((await submit(runtime, 'ses_one', { ...land, proof: 'lead' })).judgedByLead).toBe(true);
  expect(await submit(runtime, 'ses_one', land)).toMatchObject({ repeated: true, judgedByLead: true });
  runtime.judged(LEAD, ['ses_one']);
  await runtime.settledNow();
  expect(last('ses_one').state).toBe('returned');
  write(directory, 'a.txt', 'good\n');
  expect((await submit(runtime, 'ses_one', land)).judgedByLead).toBe(true);
  await runtime.settledNow();
  expect(last('ses_one').state).toBe('judge');
  runtime.judged(LEAD, ['ses_one']);
  await runtime.settledNow();
  expect(last('ses_one').state).toBe('landed');
});

describe('a restart', () => {
  it('runs a proof again that was cut off, after stopping what it left', async () => {
    const first = server();
    await turnOn(first, { proof: script('slow', `echo run >> ${root}/runs; test -e ${root}/go || sleep 300`) });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(first, 'ses_one', { directory, message: 'a' });
    await until(() => fs.existsSync(path.join(root, 'runs')) && last('ses_one').child?.start);
    const { pid } = last('ses_one').child;
    const cut = last('ses_one');
    write(root, 'go', '');
    await first.stop();
    expect(last('ses_one').state).toBe('queued');
    store.write(cut);
    const second = server();
    await second.tick();
    await second.settledNow();
    expect(() => process.kill(-pid, 0)).toThrow();
    expect(fs.readFileSync(path.join(root, 'runs'), 'utf8')).toBe('run\nrun\n');
    expect(last('ses_one').state).toBe('landed');
    expect(logOf()).toEqual(['a', 'first']);
  });

  it('finds a commit that reached the branch before the record said so', async () => {
    const first = server();
    await turnOn(first, { proof: `echo run >> ${root}/runs` });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(first, 'ses_one', { directory, message: 'a' });
    await first.settledNow();
    const landed = last('ses_one');
    await first.stop();
    store.write({ ...landed, state: 'landing', commit: undefined, endedAt: undefined });
    const second = server();
    await second.tick();
    await second.settledNow();
    expect(last('ses_one')).toMatchObject({ state: 'landed', commit: landed.commit });
    expect(fs.readFileSync(path.join(root, 'runs'), 'utf8')).toBe('run\n');
    expect(logOf()).toEqual(['a', 'first']);
  });

  it('lets one server run the queue', async () => {
    const first = server();
    await turnOn(first, { proof: 'true' });
    store.takeLease(store.lease(), process.ppid, await readWorkflowProcessStart(process.ppid));
    const second = server();
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(second, 'ses_one', { directory, message: 'a' });
    await second.tick();
    await second.settledNow();
    expect(last('ses_one').state).toBe('queued');
  });
});

describe("the project's own landing command", () => {
  const command = () => {
    const file = path.join(root, 'land.sh');
    fs.writeFileSync(file, `#!/bin/sh
printf '%s\\n' "$@" > ${root}/args
echo run >> ${root}/runs
test -e ${root}/refuse && { echo refused by the queue; exit 3; }
git add -A && git commit -qm "$OPENCHAMBER_LAND_MESSAGE" && git -C ${repo} fetch -q . "$(git rev-parse HEAD):refs/heads/work"
test -e ${root}/hang && sleep 300
exit 0
`, { mode: 0o755 });
    return `${file} finish`;
  };

  it('runs in the copy with the arguments as they are and finds the commit', async () => {
    const runtime = server();
    await turnOn(runtime, { command: command() });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory, message: 'it\'s "a"; echo $HOME', args: ['--pair', 'two words; touch x'] });
    await runtime.settledNow();
    expect(fs.readFileSync(path.join(root, 'args'), 'utf8')).toBe('finish\n--pair\ntwo words; touch x\n');
    expect(last('ses_one')).toMatchObject({ state: 'landed', commit: tip() });
    expect(logOf()[0]).toBe('it\'s "a"; echo $HOME');
  });

  it('returns what it refuses, and a copy changed after the submit', async () => {
    const runtime = server();
    await turnOn(runtime, { command: command() });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    write(root, 'refuse', '');
    await submit(runtime, 'ses_one', { directory, message: 'a' });
    await runtime.settledNow();
    await until(() => posts.length === 1);
    expect(posts[0].text).toContain('refused by the queue');
    fs.rmSync(path.join(root, 'refuse'));
    const prepared = await runtime.prepare({ directory, message: 'a' }, submitter('ses_one', directory));
    write(directory, 'a.txt', 'three\n');
    runtime.insert(prepared);
    await runtime.settledNow();
    await until(() => posts.length === 2);
    expect(posts[1].text).toContain('was changed after it was submitted');
    expect(logOf()).toEqual(['first']);
  });

  it('does not take the commit of another change for its own', async () => {
    const runtime = server();
    const other = copyOf('other');
    write(other, 'b.txt', 'two\n');
    git(other, 'commit', '-qam', 'fix: a');
    await turnOn(runtime, { command: script('refuses', `git -C ${other} push -q ${repo} other:work; exit 3`) });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory, message: 'fix: a' });
    await runtime.settledNow();
    expect(logOf()).toEqual(['fix: a', 'first']);
    expect(last('ses_one')).toMatchObject({ state: 'returned', why: expect.stringContaining('exit code 3') });
  });

  it('is not run again after a restart when its commit is already there', async () => {
    const first = server();
    await turnOn(first, { command: command() });
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    write(root, 'hang', '');
    await submit(first, 'ses_one', { directory, message: 'a' });
    await until(() => logOf().length === 2 && last('ses_one').child?.start);
    const cut = last('ses_one');
    await first.stop();
    store.write({ ...cut, commit: undefined, endedAt: undefined });
    const second = server();
    await second.tick();
    await second.settledNow();
    expect(last('ses_one')).toMatchObject({ state: 'landed', commit: tip() });
    expect(fs.readFileSync(path.join(root, 'runs'), 'utf8')).toBe('run\n');
  });
});

describe('changes nobody submitted', () => {
  const ended = (id, directory) => ({ id, parentID: LEAD, kind: 'operator-child', directory, title: `Work of ${id}`, updated: clock, idle: null, archived: null });
  const scan = async (runtime, later) => {
    clock += later;
    await runtime.tick();
    await runtime.settledNow();
  };

  it('asks the worker once and tells the lead an hour later', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    await runtime.settledNow();
    clock += 1000;
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    sessions = [ended('ses_one', directory)];
    reports.set('ses_one', { state: 'done', summary: 'Fixed' });
    await scan(runtime, 40 * MINUTE);
    await until(() => posts.length === 1);
    expect(posts[0]).toMatchObject({ to: 'ses_one', text: expect.stringContaining('still holds changes that are not on work') });
    expect(notes).toEqual([]);
    await scan(runtime, 70 * MINUTE);
    await scan(runtime, 70 * MINUTE);
    expect(posts).toHaveLength(1);
    expect(notes).toHaveLength(1);
    expect(notes[0].text).toContain('still holds changes');
    await submit(runtime, 'ses_one', { directory, message: 'a' });
    await runtime.settledNow();
    expect(last('ses_one').state).toBe('landed');
    await scan(runtime, 70 * MINUTE);
    expect(posts).toHaveLength(1);
  });

  it('does not ask for what the owner dropped', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'false' });
    clock += 1000;
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    await submit(runtime, 'ses_one', { directory, message: 'a' });
    await runtime.settledNow();
    await until(() => posts.length === 1);
    await runtime.execute(LEAD, { item: 'ses_one', decision: 'drop', reason: 'not needed' });
    sessions = [ended('ses_one', directory)];
    reports.set('ses_one', { state: 'done', summary: 'Fixed' });
    await scan(runtime, 40 * MINUTE);
    expect(posts).toHaveLength(1);
  });

  it('leaves alone a worker that works, waits or said why the changes stay', async () => {
    const runtime = server();
    await turnOn(runtime, { proof: 'true' });
    await runtime.settledNow();
    clock += 1000;
    const directory = copyOf('one');
    write(directory, 'a.txt', 'two\n');
    sessions = [ended('ses_one', directory)];
    busy = new Set(['ses_one']);
    await scan(runtime, 40 * MINUTE);
    busy = new Set();
    reports.set('ses_one', { state: 'waiting', summary: 'Build' });
    await scan(runtime, 40 * MINUTE);
    expect(posts).toEqual([]);
    reports.set('ses_one', { state: 'done', summary: 'Fixed' });
    await scan(runtime, 40 * MINUTE);
    await until(() => posts.length === 1);
    runtime.withoutLand('ses_one');
    await scan(runtime, 70 * MINUTE);
    await scan(runtime, 70 * MINUTE);
    expect([posts.length, notes.length]).toEqual([1, 0]);
  });

  it('counts copies in the shared folder nobody claims, without the landed and the empty ones', async () => {
    const copies = path.join(root, 'copies');
    fs.mkdirSync(copies);
    const runtime = server();
    await turnOn(runtime, { proof: 'true', copies });
    await runtime.settledNow();
    const [empty, lost, done] = ['empty', 'lost', 'done'].map((name) => copyOf(`copies/${name}`));
    write(lost, 'a.txt', 'lost\n');
    write(done, 'b.txt', 'done\n');
    await submit(runtime, 'ses_done', { directory: done, message: 'b' });
    await runtime.settledNow();
    await scan(runtime, 40 * MINUTE);
    expect(store.copies(repo)).toMatchObject({ total: 3, changed: [{ path: lost }] });
    const text = (await runtime.execute(LEAD, {})).landing;
    expect(text).toContain(`1 of 3 hold changes`);
    expect(text).toContain(lost);
    expect(text).not.toContain(empty);
    expect(posts).toEqual([]);
  });
});

it('gives the owner what an archived worker cannot take back, and drops it on request', async () => {
  const runtime = server();
  await turnOn(runtime, { proof: 'false' });
  const directory = copyOf('one');
  write(directory, 'a.txt', 'two\n');
  archived.add('ses_one');
  await submit(runtime, 'ses_one', { directory, message: 'a' });
  await runtime.settledNow();
  await until(() => posts.length === 1);
  expect(posts[0]).toMatchObject({ to: LEAD, text: expect.stringContaining('no longer exists or is archived') });
  await expect(runtime.execute('ses_other', { item: 'ses_one', decision: 'drop', reason: 'x' })).rejects.toThrow(/belongs to ses_lead/);
  await runtime.execute(LEAD, { item: 'ses_one', decision: 'drop', reason: 'not needed' });
  expect(last('ses_one').state).toBe('dropped');
  expect(fs.readFileSync(path.join(directory, 'a.txt'), 'utf8')).toBe('two\n');
});

it('measures landed work and the copies left behind without writing to them', async () => {
  const runtime = server();
  await turnOn(runtime, { proof: 'true' });
  const sent = copyOf('copies/sent');
  write(sent, 'a.txt', 'two\n');
  await submit(runtime, 'ses_sent', { directory: sent, message: 'fix: a' });
  await until(() => last('ses_sent').state === 'landed');
  copyOf('copies/empty');
  const old = copyOf('copies/old');
  write(old, 'new.txt', 'two\n');
  const hours = Date.now() / 1000 - 2 * 60 * 60;
  fs.utimesSync(path.join(old, 'new.txt'), hours, hours);
  const objects = git(repo, 'count-objects', '-v');
  const report = JSON.parse(execFileSync(process.execPath, [
    path.resolve(import.meta.dirname, '../../../../../scripts/landing-report.mjs'), '--project', repo, '--copies', path.join(root, 'copies'), '--branch', 'work', '--json',
  ], { encoding: 'utf8', env: { ...process.env, OPENCHAMBER_DATA_DIR: dataDir } }));
  expect(report).toMatchObject({
    landing: { landed: 1, returns: 0, ownerTurnsWhileLanding: 0 },
    copies: { copies: 3, withChanges: 1, untouchedOver1h: 1, untouchedOver24h: 0, untouchedOver1hOutsideTheQueue: 1, unreadable: [] },
  });
  expect(git(repo, 'count-objects', '-v')).toBe(objects);
});

it('tells the squad again about landed work it did not hear of', async () => {
  const first = server();
  await turnOn(first, { proof: 'true' });
  const directory = copyOf('one');
  write(directory, 'a.txt', 'two\n');
  squads.release.mockImplementation(() => { throw new Error('database is locked'); });
  await submit(first, 'squad_1/build', { directory, message: 'a' });
  await first.settledNow();
  expect(last('squad_1/build').state).toBe('landed');
  await first.tick();
  squads.release.mockReset();
  await first.tick();
  expect(squads.release).toHaveBeenCalledOnce();
  await first.stop();
  squads.release.mockReset();
  await server().tick();
  expect(squads.release).toHaveBeenCalledOnce();
});
