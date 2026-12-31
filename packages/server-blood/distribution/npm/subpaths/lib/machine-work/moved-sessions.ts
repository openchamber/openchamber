import syncFs from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { binding } from '../../native.js';
import { checkoutRollbackSchema } from './intake.js';
import type * as API from '../../../contracts/lib/machine-work/moved-sessions.js';
export type { MovedSessions, MovedTo, MoveJob, MoveParticipant } from '../../../contracts/lib/machine-work/moved-sessions.js';

const text = z.string();
const node = text.regex(/^[0-9a-f]{12}$/).nullable();
export const moveSessionId = text.regex(/^ses_[A-Za-z0-9]{8,64}$/);
export const moveOperationId = z.uuid();
export const movedSchema = z.object({
  nodeId: node, machine: text, sessionId: moveSessionId, directory: text, key: text.nullable(), at: z.number(),
});
const base = z.object({ sessionId: moveSessionId, source: node, target: node, copyId: moveSessionId });
const job = z.discriminatedUnion('phase', [
  base.extend({ phase: z.enum(['locking', 'staging']) }),
  base.extend({ phase: z.literal('commit'), destination: movedSchema, pushed: z.boolean(), durable: z.literal(true).optional() }),
]);
const participant = z.object({
  sessionId: moveSessionId, owner: text,
  phase: z.enum(['source', 'deleting', 'preparing', 'checkout-ready', 'importing', 'prepared', 'discarding', 'discarded', 'released', 'deleted']),
  digest: text.optional(), directory: text.optional(), checkoutRollback: checkoutRollbackSchema.optional(),
});
const redirects = z.record(text, movedSchema);
const journal = z.object({
  version: z.literal(1), redirects, hubRedirects: redirects.default({}),
  jobs: z.record(moveOperationId, job), participants: z.record(moveOperationId, participant),
});
type Journal = z.output<typeof journal>;
const finish = binding<(next: Journal, operation: string, redirect?: API.MovedTo) => void>('machineWork.journalFinish');
const locked = binding<(participants: Journal['participants']) => string[]>('machineWork.journalLocked');
const checkout = binding<(participants: Journal['participants'], path: string, own: string, absolute: (path: string) => string) => boolean>('machineWork.journalCheckout');

export class MoveJournalWriteError extends Error {}
function flushFolder(path: string) {
  if (process.platform === 'win32') return;
  const file = syncFs.openSync(path, 'r');
  try { syncFs.fsyncSync(file); } finally { syncFs.closeSync(file); }
}
function load(path: string): Journal {
  try { return journal.parse(JSON.parse(syncFs.readFileSync(path, 'utf8'))); } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') {
      return { version: 1, redirects: {}, hubRedirects: {}, jobs: {}, participants: {} };
    }
    throw new Error(`Cannot read the session move journal at ${path}`, { cause: error });
  }
}
function store(path: string, state: Journal) {
  const folder = dirname(path);
  if (syncFs.mkdirSync(folder, { recursive: true, mode: 0o700 })) flushFolder(dirname(folder));
  const temporary = `${path}.${process.pid}.tmp`;
  const file = syncFs.openSync(temporary, 'w', 0o600);
  try {
    syncFs.writeFileSync(file, JSON.stringify(state));
    syncFs.fsyncSync(file);
  } finally { syncFs.closeSync(file); }
  syncFs.renameSync(temporary, path);
  flushFolder(folder);
}
export const createMovedSessions: typeof API.createMovedSessions = dataDir => {
  const path = join(dataDir, 'machine-work', 'session-moves.json');
  let state = load(path);
  let moving = new Set(locked(state.participants));
  let broken = false;
  function durable(run: () => void) {
    try { run(); } catch (cause) {
      broken = true;
      throw new MoveJournalWriteError('The session move journal could not be made durable', { cause });
    }
  }
  function update(edit: (next: Journal) => void) {
    if (broken) throw new MoveJournalWriteError('Restart this computer to recover the session move journal');
    const next = structuredClone(state);
    edit(next);
    durable(() => store(path, next));
    state = next;
  }
  const getLocal = (id: string) => state.redirects[id] ?? null;
  return {
    getLocal,
    get: id => getLocal(id) ?? state.hubRedirects[id] ?? null,
    isWritable: () => !broken,
    confirmDurable: () => durable(() => flushFolder(dirname(path))),
    isMoving: id => moving.has(id),
    isCheckoutMoving: (directory, own) => checkout(state.participants, resolve(directory), own, value => resolve(value)),
    participant: operation => state.participants[operation],
    job: operation => state.jobs[operation],
    jobs: () => Object.entries(state.jobs),
    saveJob: (operation, value) => update(next => { next.jobs[operation] = value; }),
    finishJob: (operation, redirect) => update(next => finish(next, operation, redirect)),
    saveParticipant(operation, value, redirect) {
      update(next => {
        next.participants[operation] = value;
        if (redirect) next.redirects[value.sessionId] = redirect;
      });
      moving = new Set(locked(state.participants));
    },
  };
};
