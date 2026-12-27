#!/usr/bin/env node
// Prints what finished agent work cost, by kind and model, for a time range. Reads both databases read-only.
//   node scripts/budget-report.mjs [--from <date>] [--to <date>] [--project <text in the path>] [--json]
// Squad tasks come from the squad store. ownWork sessions come from the budget records; sessions from before
// those records count as landed when they reported done, with the tokens of their whole life.
// An item's total includes the items it ran itself, so the groups add up to more than "everything".
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { DatabaseSync } from 'node:sqlite';
import { parseArgs } from 'node:util';

const WEEK = 7 * 24 * 60 * 60_000;
const ENDED = ['done', 'failed'];

const { values } = parseArgs({ options: { from: { type: 'string' }, to: { type: 'string' }, project: { type: 'string' }, json: { type: 'boolean' } } });
const moment = (name, fallback) => {
  if (values[name] === undefined) return fallback;
  const at = new Date(/^\d{4}-\d\d-\d\d$/.test(values[name]) ? `${values[name]}T00:00` : values[name]).getTime();
  if (Number.isNaN(at)) {
    console.error(`--${name} is a date, for example --${name} 2026-07-01 or --${name} 2026-07-01T18:00`);
    process.exit(1);
  }
  return at;
};
const to = moment('to', Date.now());
const from = moment('from', to - WEEK);

const openStore = (file) => (fs.existsSync(file) ? new DatabaseSync(file, { readOnly: true }) : null);
const store = openStore(path.join(process.env.OPENCHAMBER_DATA_DIR || path.join(os.homedir(), '.config', 'openchamber'), 'openchamber.sqlite'));
const openCode = openStore(process.env.OPENCODE_DB || path.join(process.env.XDG_DATA_HOME || path.join(os.homedir(), '.local', 'share'), 'opencode', 'opencode.db'));
if (!store) {
  console.error('There is no openchamber.sqlite. Set OPENCHAMBER_DATA_DIR.');
  process.exit(1);
}

const add = (a, b) => ({ tokens: a.tokens + b.tokens, cost: a.cost + b.cost });
const nothing = { tokens: 0, cost: 0 };
const inRange = (at) => at >= from && at < to;
const ofProject = (directory) => !values.project || String(directory).includes(values.project);

const goesOn = ({ outcome, report, reason }) => outcome === 'ready' || Boolean(report?.question) || reason?.startsWith('Stopped at its limit');
const squadRows = () => store.prepare('SELECT body FROM pools').all().map(({ body }) => JSON.parse(body))
  .filter(({ directory }) => ofProject(directory))
  .flatMap((pool) => pool.tasks.flatMap((task) => {
    const { state, accepted, closed, spent, finishedAt, replyTo, landing, history = [], overBudget } = task;
    if (!spent || replyTo || !finishedAt || !inRange(finishedAt) || state === 'running' || state === 'queued') return [];
    const landed = state === 'done' && accepted && !landing?.open && !closed;
    const dropped = state === 'cancelled' || Boolean(closed) || (!landed && (pool.closedAt !== undefined || pool.state === 'stopped'));
    if (!landed && !dropped) return [];
    const returned = history.slice(0, -1).filter((attempt) => !goesOn(attempt) && attempt.spent).reduce((sum, attempt) => add(sum, attempt.spent), nothing);
    return [{ item: `${pool.poolId}/${task.key}`, owner: pool.owner, kind: `squad ${task.role}`, model: task.model, landed, spent, returned: landed ? returned : spent, stopped: overBudget !== undefined }];
  }));

const hasBudgets = Boolean(store.prepare("SELECT 1 FROM sqlite_master WHERE name='budget_items'").get());
const recorded = hasBudgets ? store.prepare("SELECT body FROM budget_items WHERE json_extract(body,'$.source')='session'").all().map(({ body }) => JSON.parse(body)) : [];
const recordedRows = () => recorded.filter(({ state, at, directory, project }) => state !== 'open' && inRange(at) && ofProject(directory ?? project))
  .map(({ item, owner, model, state, spent, returned, stopped }) => ({ item, owner, kind: 'ownWork session', model, landed: state === 'landed', spent, returned, stopped: Boolean(stopped) }));

const olderRows = () => {
  if (!openCode) return [];
  const known = new Set(recorded.map(({ item }) => item));
  const sessions = openCode.prepare(`SELECT id,parent_id,directory,model,cost,json_extract(metadata,'$.openchamber') AS own,
    tokens_input+tokens_output+tokens_reasoning+tokens_cache_read+tokens_cache_write AS tokens FROM session_v2 WHERE time_updated>=?`).all(from);
  const children = Map.groupBy(sessions.filter(({ parent_id }) => parent_id), ({ parent_id }) => parent_id);
  const total = ({ id, tokens, cost }) => (children.get(id) ?? []).reduce((sum, child) => add(sum, total(child)), { tokens: tokens ?? 0, cost: cost ?? 0 });
  return sessions.flatMap((session) => {
    const { kind, poolId, parentID, report } = JSON.parse(session.own ?? '{}');
    if (kind !== 'operator-child' || poolId || !ENDED.includes(report?.state) || !inRange(report.at) || known.has(session.id) || !ofProject(session.directory)) return [];
    const spent = total(session);
    const landed = report.state === 'done';
    return [{ item: session.id, owner: parentID, kind: 'ownWork session', model: JSON.parse(session.model ?? '{}').id, landed, spent, returned: landed ? nothing : spent, stopped: false }];
  });
};

const median = (list) => {
  const sorted = [...list].sort((a, b) => a - b);
  const middle = sorted.length / 2;
  return sorted.length % 2 ? sorted[Math.floor(middle)] : sorted.length ? (sorted[middle - 1] + sorted[middle]) / 2 : null;
};
const percent = (part, whole) => (whole ? Math.round((part / whole) * 1000) / 10 : 0);
const describe = (rows) => {
  const items = new Set(rows.map(({ item }) => item));
  const landed = rows.filter((row) => row.landed);
  const own = rows.filter(({ owner }) => !items.has(owner));
  const total = own.reduce((sum, { spent }) => add(sum, spent), nothing);
  const wasted = own.reduce((sum, { returned }) => sum + returned.tokens, 0);
  return {
    landed: landed.length, dropped: rows.length - landed.length, stoppedAtLimit: rows.filter(({ stopped }) => stopped).length,
    medianTokens: median(landed.map(({ spent }) => spent.tokens)), totalTokens: total.tokens, tokensPerLanded: landed.length ? Math.round(total.tokens / landed.length) : null,
    dollars: Math.round(total.cost * 100) / 100, returnedAndDroppedPercent: percent(wasted, total.tokens),
  };
};

const rows = [...squadRows(), ...recordedRows(), ...olderRows()].filter(({ spent }) => spent.tokens > 0);
const groups = [...Map.groupBy(rows, ({ kind, model }) => `${kind}, ${model ?? 'model unknown'}`)]
  .map(([name, list]) => ({ name, ...describe(list) })).sort((a, b) => b.totalTokens - a.totalTokens);
const report = { from: new Date(from).toISOString(), to: new Date(to).toISOString(), all: describe(rows), groups };

const million = (value) => (value === null ? null : Math.round(value / 1e5) / 10);
if (values.json) console.log(JSON.stringify(report, null, 2));
else {
  console.log(`Finished items from ${new Date(from).toLocaleString()} to ${new Date(to).toLocaleString()}, tokens in millions, cache included`);
  console.table(Object.fromEntries([{ name: 'everything', ...report.all }, ...groups].map(({ name, medianTokens, totalTokens, tokensPerLanded, landed, dropped, stoppedAtLimit, dollars, returnedAndDroppedPercent }) => [name, {
    landed, dropped, 'at limit': stoppedAtLimit, median: million(medianTokens), 'per landed': million(tokensPerLanded), total: million(totalTokens), '$': dollars, 'returned+dropped %': returnedAndDroppedPercent,
  }])));
}
