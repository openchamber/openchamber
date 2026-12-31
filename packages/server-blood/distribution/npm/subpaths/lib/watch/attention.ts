import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { binding } from '../../native.js';
import { createMessageId } from '../dispatch-results/message.js';
import { LEAD_WATCH, storedChoice, type Batch, type WakeChoice } from './contracts.js';
import type * as API from '../../../contracts/lib/watch/attention.js';
export type { Completion, WorkSnapshot } from '../../../contracts/lib/watch/attention.js';

export const NO_RESULT = 'stopped without a result';
const request = z.object({ item: z.string(), choice: storedChoice, done: z.boolean(), token: z.string().optional(), muted: z.boolean().optional() });
const state = z.object({ revision: z.string(), armed: z.boolean(), covered: z.boolean(), last: z.string(), requests: z.array(request) });
type State = z.output<typeof state>;
type Signal = (message: string, stoppedAt?: number, result?: API.Completion) => void;
const change = binding<(state: State, item: string, choice: WakeChoice | false, token: typeof randomUUID) => boolean>('watch.change');
const complete = binding<(state: State, result: API.Completion) => string | undefined>('watch.complete');
const settle = binding<(state: State, snapshot: API.WorkSnapshot, send: Signal, checkedAt: number) => boolean>('watch.settle');
const query = `SELECT json_extract(payload,'$.text') AS text, json_extract(payload,'$.state') AS state FROM watch_events
  WHERE owner=? AND seq>? AND coalesce(json_extract(payload,'$.machineId') || ':','') || child=?
  AND json_extract(payload,'$.state') NOT IN ('waiting','needs-decision') ORDER BY seq LIMIT 1`;
export const createAttention: typeof API.createAttention = (db, now) => {
  db.exec('CREATE TABLE IF NOT EXISTS watch_attention(owner TEXT PRIMARY KEY,body TEXT NOT NULL)');
  const remove = (owner: string) => db.run('DELETE FROM watch_attention WHERE owner=?', [owner]);
  const discardStop = (owner: string) =>
    db.run("DELETE FROM watch_deliveries WHERE owner=? AND json_extract(payload,'$.stoppedAt') IS NOT NULL", [owner]);
  function read(owner: string): State {
    const row = db.get('SELECT body FROM watch_attention WHERE owner=?', [owner]);
    return row ? state.parse(JSON.parse(String(row.body))) : { revision: '', armed: false, covered: false, last: '', requests: [] };
  }
  function save(owner: string, entry: State) {
    if (!entry.armed && !entry.requests.length) return remove(owner);
    entry.revision = randomUUID();
    db.run('INSERT OR REPLACE INTO watch_attention VALUES(?,?)', [owner, JSON.stringify(entry)]);
  }
  function signal(owner: string, text: string, stoppedAt?: number, result?: API.Completion) {
    const id = createMessageId(now());
    const batch: Batch = { sessionID: owner, id, text, description: 'Team alert', stoppedAt,
      silence: result?.silence, parts: result?.pending ? [{ text, pending: result.pending }] : undefined,
      metadata: { source: 'openchamber-watch', watchId: LEAD_WATCH, batchId: id, count: 1, kind: 'alarm' } };
    db.run('INSERT INTO watch_deliveries VALUES(?,?,?)', [id, owner, JSON.stringify(batch)]);
  }
  function finish(owner: string, entry: State, result: API.Completion) {
    const text = complete(entry, result);
    if (text) signal(owner, text, undefined, result);
  }
  return {
    read, remove, discardStop,
    change: (owner, item, choice, revision) => db.transaction(() => {
      const current = read(owner);
      if (current.revision !== revision) return false;
      if (change(current, item, choice, randomUUID)) signal(owner, 'Your remaining assignments finished. Read lead.board.');
      save(owner, current);
      return true;
    }),
    replaceChild: (owner, previous, next) => db.transaction(() => {
      const current = read(owner);
      const target = current.requests.find(row => !row.done && row.item === previous);
      if (!target) return;
      target.item = next;
      save(owner, current);
    }),
    owners: () => db.all("SELECT owner FROM watch_attention WHERE json_extract(body,'$.armed')=1").map(row => String(row.owner)),
    cursor: owner => Number(db.get('SELECT max(seq) AS seq FROM watch_events WHERE owner=?', [owner])?.seq ?? 0),
    ownResult: owner => db.transaction(() => {
      discardStop(owner);
      const current = read(owner);
      if (current.armed) save(owner, { ...current, covered: true, last: '' });
    }),
    reported(owner, result) {
      discardStop(owner);
      const current = read(owner);
      finish(owner, current, result);
      save(owner, current);
    },
    settle: (owner, revision, snapshot, checkedAt) => db.transaction(() => {
      const current = read(owner);
      if (current.armed && current.revision === revision && settle(current, snapshot,
        (message, stop, result) => signal(owner, message, stop, result), checkedAt)) save(owner, current);
    }),
    started: (owner, assignments = [], after) => db.transaction(() => {
      discardStop(owner);
      const before = read(owner);
      const arm = { armed: true, covered: false, last: '' };
      if (!assignments.length) return save(owner, { ...before, ...arm });
      const current = { ...before };
      if (assignments.some(row => row.item.startsWith('squad_'))) Object.assign(current, arm);
      const token = randomUUID();
      const previous = before.requests.filter(row => assignments.some(next => next.item === row.item));
      for (const { item, choice } of assignments) {
        current.requests = current.requests.filter(row => row.item !== item);
        current.requests.push({ item, choice: choice || {}, muted: !choice, done: false, token });
        if (after === undefined) continue;
        const event = db.get(query, [owner, after, item]);
        if (event) finish(owner, current, { item, text: String(event.text), missing: event.state === NO_RESULT });
      }
      save(owner, current);
      return () => db.transaction(() => {
        const latest = read(owner);
        const pending = latest.requests.filter(row => row.token === token && !row.done);
        if (!pending.length) return;
        latest.requests = latest.requests.filter(row => !pending.includes(row));
        latest.requests.push(...previous.filter(row => pending.some(next => next.item === row.item)));
        if (latest.revision === current.revision) {
          latest.armed = before.armed;
          latest.covered = before.covered;
          latest.last = before.last;
        }
        save(owner, latest);
      });
    }),
  };
};
