import fs from 'node:fs';
import path from 'node:path';

import { z } from 'zod';

import { checkoutRollbackSchema } from './intake.js';

const nodeId = z.string().regex(/^[0-9a-f]{12}$/).nullable();
export const moveSessionId = z.string().regex(/^ses_[A-Za-z0-9]{8,64}$/);
export const moveOperationId = z.uuid();
export const movedSchema = z.object({
  nodeId, machine: z.string(), sessionId: moveSessionId, directory: z.string(), key: z.string().nullable(), at: z.number(),
});
export type MovedTo = z.infer<typeof movedSchema>;
const legacyFile = z.object({ version: z.literal(1), sessions: z.record(z.string(), movedSchema) });

const jobBase = z.object({ sessionId: moveSessionId, source: nodeId, target: nodeId, copyId: moveSessionId });
const jobSchema = z.discriminatedUnion('phase', [
  jobBase.extend({ phase: z.enum(['locking', 'staging']) }),
  jobBase.extend({ phase: z.literal('commit'), destination: movedSchema, pushed: z.boolean(), durable: z.literal(true).optional() }),
]);
export type MoveJob = z.infer<typeof jobSchema>;
const participantSchema = z.object({
  sessionId: moveSessionId,
  owner: z.string(),
  phase: z.enum(['source', 'deleting', 'preparing', 'checkout-ready', 'importing', 'prepared', 'discarding', 'discarded', 'released', 'deleted']),
  digest: z.string().optional(),
  directory: z.string().optional(),
  checkoutRollback: checkoutRollbackSchema.optional(),
});
export type MoveParticipant = z.infer<typeof participantSchema>;
const stateSchema = z.object({
  version: z.literal(1),
  redirects: z.record(z.string(), movedSchema),
  hubRedirects: z.record(z.string(), movedSchema).default({}),
  jobs: z.record(moveOperationId, jobSchema),
  participants: z.record(moveOperationId, participantSchema),
});
type MoveState = z.infer<typeof stateSchema>;

const readFile = <T>(file: string, schema: z.ZodType<T>): T | null => {
  try {
    return schema.parse(JSON.parse(fs.readFileSync(file, 'utf8')));
  } catch (error) {
    if (error instanceof Error && 'code' in error && error.code === 'ENOENT') return null;
    throw new Error(`Cannot read the session move journal at ${file}`, { cause: error });
  }
};

export class MoveJournalWriteError extends Error {}

function syncDirectory(directory: string) {
  if (process.platform === 'win32') return;
  const handle = fs.openSync(directory, 'r');
  try { fs.fsyncSync(handle); } finally { fs.closeSync(handle); }
}

function writeState(file: string, state: MoveState) {
  const directory = path.dirname(file);
  if (fs.mkdirSync(directory, { recursive: true, mode: 0o700 })) syncDirectory(path.dirname(directory));
  const temporary = `${file}.${process.pid}.tmp`;
  const handle = fs.openSync(temporary, 'w', 0o600);
  try {
    fs.writeFileSync(handle, JSON.stringify(state));
    fs.fsyncSync(handle);
  } finally {
    fs.closeSync(handle);
  }
  fs.renameSync(temporary, file);
  syncDirectory(directory);
}

const holdsSession = (participant: MoveParticipant) =>
  participant.phase !== 'released' && participant.phase !== 'deleted';

export function createMovedSessions(dataDir: string) {
  const file = path.join(dataDir, 'machine-work', 'session-moves.json');
  const legacy = readFile(path.join(path.dirname(file), 'moved-sessions.json'), legacyFile);
  const restored = readFile(file, stateSchema);
  let state = restored ?? { version: 1, redirects: {}, hubRedirects: {}, jobs: {}, participants: {} };
  let writeFailed = false;
  const locked = new Set(Object.values(state.participants).filter(holdsSession).map(({ sessionId }) => sessionId));
  const getLocal = (sessionId: string): MovedTo | null => state.redirects[sessionId] ?? legacy?.sessions[sessionId] ?? null;

  const update = (edit: (next: MoveState) => void) => {
    if (writeFailed) throw new MoveJournalWriteError('Restart this computer to recover the session move journal');
    const next = structuredClone(state);
    edit(next);
    try {
      writeState(file, next);
    } catch (error) {
      writeFailed = true;
      throw new MoveJournalWriteError('The session move journal could not be made durable', { cause: error });
    }
    state = next;
  };

  return {
    getLocal,
    isWritable: () => !writeFailed,
    confirmDurable() {
      try { syncDirectory(path.dirname(file)); } catch (error) {
        writeFailed = true;
        throw new MoveJournalWriteError('The session move journal could not be made durable', { cause: error });
      }
    },
    get: (sessionId: string): MovedTo | null => getLocal(sessionId) ?? state.hubRedirects[sessionId] ?? null,
    isMoving: (sessionId: string) => locked.has(sessionId),
    isCheckoutMoving(directory: string, except: string) {
      const target = path.resolve(directory);
      return Object.entries(state.participants).some(([operation, entry]) => {
        const checkout = entry.checkoutRollback?.directory ?? entry.directory;
        return operation !== except && checkout !== undefined && path.resolve(checkout) === target;
      });
    },
    participant: (operation: string): MoveParticipant | undefined => state.participants[operation],
    job: (operation: string): MoveJob | undefined => state.jobs[operation],
    jobs: () => Object.entries(state.jobs),
    saveJob: (operation: string, job: MoveJob) => update((next) => { next.jobs[operation] = job; }),
    finishJob(operation: string, redirect?: MovedTo) {
      update((next) => {
        const job = next.jobs[operation];
        if (job && redirect && job.source !== null) next.hubRedirects[job.sessionId] = redirect;
        delete next.jobs[operation];
      });
    },
    saveParticipant(operation: string, participant: MoveParticipant, redirect?: MovedTo) {
      update((next) => {
        next.participants[operation] = participant;
        if (redirect) next.redirects[participant.sessionId] = redirect;
      });
      if (holdsSession(participant)) locked.add(participant.sessionId);
      else if (![...Object.values(state.participants)].some((entry) => entry.sessionId === participant.sessionId && holdsSession(entry))) locked.delete(participant.sessionId);
    },
  };
}

export type MovedSessions = ReturnType<typeof createMovedSessions>;
