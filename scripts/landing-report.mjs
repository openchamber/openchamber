#!/usr/bin/env node
// Measures how agents' finished work reaches its branch. Reads only: the copies' own index and objects stay untouched.
//   node scripts/landing-report.mjs [--project <root>] [--copies <folder> --branch <name>] [--json]
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { parseArgs } from 'node:util';

const HOUR = 60 * 60_000;
const OPEN = ['judge', 'queued', 'proving', 'landing', 'returned', 'decision', 'unsubmitted'];
const IDENTITY = {
  GIT_AUTHOR_NAME: 'report', GIT_AUTHOR_EMAIL: 'report@localhost', GIT_COMMITTER_NAME: 'report', GIT_COMMITTER_EMAIL: 'report@localhost',
};

const git = (cwd, args, env = {}) => execFileSync('git', args, {
  cwd, encoding: 'utf8', maxBuffer: 256 * 1024 * 1024, stdio: ['ignore', 'pipe', 'pipe'], env: { ...process.env, GIT_OPTIONAL_LOCKS: '0', ...env },
}).trimEnd();
const succeeds = (cwd, args) => {
  try { git(cwd, args); return true; } catch (error) { if (error.status === 1) return false; throw error; }
};

const median = (values) => [...values].sort((a, b) => a - b)[Math.floor(values.length / 2)];
const minutes = (ms) => (ms === undefined ? null : Math.round(ms / 6000) / 10);

const readRecords = async (project) => {
  const file = path.join(process.env.OPENCHAMBER_DATA_DIR || path.join(os.homedir(), '.config', 'openchamber'), 'openchamber.sqlite');
  if (!fs.existsSync(file)) return null;
  const { DatabaseSync } = await import('node:sqlite');
  const db = new DatabaseSync(file, { readOnly: true });
  try {
    if (!db.prepare("SELECT 1 FROM sqlite_master WHERE name='landing_records'").get()) return null;
    const rows = project ? db.prepare('SELECT body FROM landing_records WHERE project=?').all(fs.realpathSync(project)) : db.prepare('SELECT body FROM landing_records').all();
    return rows.map(({ body }) => JSON.parse(body));
  } finally {
    db.close();
  }
};

const describeRecords = (records) => {
  const landed = records.filter(({ state }) => state === 'landed');
  const times = landed.map(({ submitted, endedAt, at }) => (endedAt ?? at) - submitted);
  return {
    states: Object.fromEntries(Map.groupBy(records, ({ state }) => state).entries().map(([state, list]) => [state, list.length])),
    landed: landed.length,
    submitToLandedMinutes: { median: minutes(median(times)), longest: minutes(times.length ? Math.max(...times) : undefined) },
    returns: records.reduce((sum, record) => sum + record.returns, 0),
    ownerTurnsWhileLanding: records.reduce((sum, record) => sum + record.turns, 0),
  };
};

const lastTouched = (copy, status) => {
  const files = status.split('\0').filter((entry) => /^[ A-Z?!]{2} /.test(entry)).map((entry) => path.join(copy, entry.slice(3)));
  const times = files.map((file) => fs.lstatSync(file, { throwIfNoEntry: false })?.mtimeMs ?? 0);
  const committed = Number(git(copy, ['log', '-1', '--format=%ct', 'HEAD'])) * 1000;
  return Math.max(status ? 0 : committed, ...times) || committed;
};

const readCopy = (copy, tips, objects, scratch) => {
  const status = git(copy, ['status', '--porcelain', '-z']);
  const head = git(copy, ['rev-parse', '--verify', 'HEAD']);
  if (!status && tips.some((tip) => succeeds(copy, ['merge-base', '--is-ancestor', head, tip]))) return null;
  const index = path.join(scratch, 'index');
  fs.rmSync(index, { force: true });
  const own = git(copy, ['rev-parse', '--path-format=absolute', '--git-path', 'index']);
  if (fs.existsSync(own)) fs.copyFileSync(own, index);
  const env = { ...IDENTITY, GIT_INDEX_FILE: index, GIT_OBJECT_DIRECTORY: path.join(scratch, 'objects'), GIT_ALTERNATE_OBJECT_DIRECTORIES: objects };
  git(copy, ['add', '-A'], env);
  const tree = git(copy, ['write-tree'], env);
  const snapshot = git(copy, ['commit-tree', tree, '-p', head, '-m', 'report'], env);
  const onBranch = tips.some((tip) => {
    try {
      return git(copy, ['merge-tree', '--write-tree', '--no-messages', tip, snapshot], env).split('\n')[0] === git(copy, ['rev-parse', `${tip}^{tree}`], env);
    } catch (error) {
      if (error.status === 1) return false;
      throw error;
    }
  });
  return onBranch ? null : { tree, touched: lastTouched(copy, status) };
};

const describeCopies = (folder, branch, records) => {
  const top = fs.realpathSync(folder);
  const copies = fs.readdirSync(top).map((name) => path.join(top, name)).filter((copy) => fs.existsSync(path.join(copy, '.git')));
  const landedTrees = new Set(records.filter(({ state }) => state === 'landed').map(({ tree }) => tree));
  const inQueue = new Set(records.filter(({ state }) => OPEN.includes(state)).map(({ directory }) => directory));
  const scratch = fs.mkdtempSync(path.join(os.tmpdir(), 'landing-report-'));
  const changed = [];
  const unreadable = [];
  try {
    fs.mkdirSync(path.join(scratch, 'objects'));
    for (const copy of copies) {
      try {
        const objects = git(copy, ['rev-parse', '--path-format=absolute', '--git-path', 'objects']);
        const tips = [...new Set(git(copy, ['for-each-ref', '--format=%(objectname)', `refs/heads/${branch}`, `refs/remotes/*/${branch}`]).split('\n').filter(Boolean))];
        if (!tips.length) throw new Error(`there is no branch ${branch}`);
        const changes = readCopy(copy, tips, objects, scratch);
        if (changes && !landedTrees.has(changes.tree)) changed.push({ copy, idle: Date.now() - changes.touched, inQueue: inQueue.has(copy) });
      } catch (error) {
        unreadable.push(`${copy}: ${String(error.stderr || error.message).trim().split('\n')[0]}`);
      }
    }
  } finally {
    fs.rmSync(scratch, { recursive: true, force: true });
  }
  const over = (hours, list = changed) => list.filter(({ idle }) => idle > hours * HOUR).length;
  return {
    copies: copies.length, withChanges: changed.length, untouchedOver1h: over(1), untouchedOver24h: over(24),
    untouchedOver1hOutsideTheQueue: over(1, changed.filter((entry) => !entry.inQueue)), unreadable,
  };
};

const { values } = parseArgs({ options: { project: { type: 'string' }, copies: { type: 'string' }, branch: { type: 'string' }, json: { type: 'boolean' } } });
if (Boolean(values.copies) !== Boolean(values.branch)) {
  console.error('Give --copies and --branch together.');
  process.exit(1);
}
const records = await readRecords(values.project);
const report = {
  landing: records ? describeRecords(records) : 'no landing table yet',
  ...(values.copies && { copies: describeCopies(values.copies, values.branch, records ?? []) }),
};
if (values.json) console.log(JSON.stringify(report, null, 2));
else for (const [part, facts] of Object.entries(report)) console.log(part, facts);
