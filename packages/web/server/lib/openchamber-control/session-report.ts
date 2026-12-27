import { z } from 'zod';
import {
  REPORT_MAX_MINUTES,
  REPORT_NO_IDLE,
  REPORT_STATES,
  nextEpisode,
  sessionReportMetadataSchema,
} from '../dispatch-results/report.js';
import { landingNote, type LandGiven } from '../landing/submit.js';
import type { LandingRuntime } from '../landing/runtime.js';
import { childOwnerOf, isOperatorChildSession } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError } from './error.js';
import { REPORT_TOOL } from './actions.js';
import type { ControlInput, StoredSessionMetadata } from './contracts.js';
import type { SessionReport } from '../dispatch-results/report.js';
import { bindWait, describeItem } from '../dispatch-results/bound-wait.js';
import type { BoundItem, RunningWorkItem } from '../dispatch-results/bound-wait.js';

export type ReportPatch = {
  openchamber: { report: { [Field in keyof Required<SessionReport>]: SessionReport[Field] | null } };
};

export interface SessionReportDependencies {
  updateSessionMetadata: ((sessionId: string, update: (metadata: StoredSessionMetadata | undefined) => ReportPatch | null, options: { directory: string }) => Promise<{ changed: boolean }>) | null;
  readSession: (sessionId: string) => Promise<{ parentID?: unknown; title?: unknown; metadata?: unknown; location?: { directory?: unknown } | null | undefined }>;
  readLastIdleId: (sessionId: string) => Promise<string | null | undefined>;
  readWork?: ((sessionId: string, directory: string) => Promise<RunningWorkItem[] | null>) | null | undefined;
  landings?: Pick<LandingRuntime, 'prepare' | 'insert' | 'discard' | 'withoutLand'> | null | undefined;
  now?: () => number;
}

const text = z.string().trim().min(1);

const blank = z.union([z.null(), z.string().trim().pipe(z.literal(''))]).transform(() => undefined);

const ids = z.union([
  z.array(z.string().trim().min(1)),
  z.string().transform((value) => value.split(/[\s,]+/).filter(Boolean)),
]);

const flag = blank.or(z.union([z.boolean(), z.enum(['true', 'false']).transform((value) => value === 'true')]));

const inputSchema = z.object({
  state: z.string().trim().pipe(z.enum(REPORT_STATES)),
  summary: text,
  waitingFor: blank.or(text).optional(),
  waitingOn: z.null().transform(() => undefined).or(ids).optional(),
  minutes: blank.or(z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().min(1).max(REPORT_MAX_MINUTES))).optional(),
  question: blank.or(text).optional(),
  waitOver: flag.optional(),
});
const reportFieldSchema = inputSchema.keyof();

const FIELD_RULES = {
  state: `state is required: one of ${REPORT_STATES.join(', ')}`,
  summary: 'summary is required: the result or where things stand, in plain words',
  waitingFor: 'waitingFor is what will wake this session',
  waitingOn: 'waitingOn is a list of the ids of what will wake this session',
  minutes: `minutes is how long the wait should take, a whole number from 1 to ${REPORT_MAX_MINUTES}`,
  question: 'question is the decision you need, in plain text',
  waitOver: 'waitOver is true or false: whether what you reported waiting for before has come or is no longer needed',
};

const FINAL = ['done', 'failed'];
const AGAIN = `Fix it and call ${REPORT_TOOL} again.`;

const parseReport = (input: ControlInput) => {
  const parsed = inputSchema.safeParse(input);
  if (!parsed.success) {
    const fields = [...new Set(parsed.error.issues.flatMap((issue) => {
      const field = reportFieldSchema.safeParse(issue.path[0]);
      return field.success ? [field.data] : [];
    }))];
    throw new OpenChamberControlError(`${fields.map((field) => FIELD_RULES[field]).join('; ') || 'The report could not be read'}. ${AGAIN}`, 400);
  }
  const { state, waitingFor, minutes, question } = parsed.data;
  if (state === 'waiting' && (waitingFor === undefined || minutes === undefined)) {
    throw new OpenChamberControlError(`waiting needs waitingFor, what will wake this session, and minutes, how long that should take. ${AGAIN}`, 400);
  }
  if (state === 'needs-decision' && question === undefined) {
    throw new OpenChamberControlError(`needs-decision needs question: the decision you need, in plain text. ${AGAIN}`, 400);
  }
  const land = input.land ?? undefined;
  if (land !== undefined && state !== 'done') throw new OpenChamberControlError(`land goes only with finished work: state done. ${AGAIN}`, 400);
  return { ...parsed.data, land };
};

export const createSessionReport = ({ updateSessionMetadata, readSession, readLastIdleId, readWork, landings, now = Date.now }: SessionReportDependencies) => {
  const bind = async (sessionId: string, directory: string, requested: string[] | undefined): Promise<BoundItem[] | null> => {
    if (!readWork) return null;
    const running = await readWork(sessionId, directory);
    if (!running) return null;
    const bound = bindWait(requested, running);
    if ('error' in bound) throw new OpenChamberControlError(`${bound.error} ${AGAIN}`, 400);
    return bound.items;
  };

  const prepareLand = async (land: LandGiven, session: Awaited<ReturnType<typeof readSession>>, sessionId: string, directory: string, summary: string) => {
    if (land === undefined) return null;
    const owner = childOwnerOf(session);
    if (!landings || owner?.kind !== 'local') {
      throw new OpenChamberControlError(`Nothing was submitted: land works only on the machine of the one who runs you. Leave land out and say in summary where the changes are. ${AGAIN}`, 400);
    }
    return landings.prepare(land, { item: sessionId, owner: owner.sessionId, worker: sessionId, title: asNonEmptyString(session.title) ?? summary, directory });
  };

  const refuse = () => new OpenChamberControlError(`${REPORT_TOOL} is only for a session another agent runs; end your turn with your answer`, 403);

  const report = async (input: ControlInput, contextSessionId: string | null | undefined) => {
    if (!contextSessionId) throw refuse();
    const { state, summary, waitingFor, waitingOn, minutes, question, waitOver = false, land } = parseReport(input);
    if (!updateSessionMetadata) throw new OpenChamberControlError('Reporting a status is not available on this server', 503);
    const session = await readSession(contextSessionId);
    if (asNonEmptyString(session.parentID) || !isOperatorChildSession(session)) throw refuse();
    const directory = asNonEmptyString(session.location?.directory) ?? '';
    const waiting = state === 'waiting';
    const bound = waiting ? await bind(contextSessionId, directory, waitingOn) : null;
    const afterIdleId = await readLastIdleId(contextSessionId).catch(() => undefined);
    const prepared = await prepareLand(land, session, contextSessionId, directory, summary);
    const at = now();
    const { changed } = await updateSessionMetadata(contextSessionId, (metadata) => (isOperatorChildSession({ metadata }) ? {
      openchamber: {
        report: {
          state,
          summary,
          waitingFor: waiting ? waitingFor ?? null : null,
          waitingOn: bound,
          minutes: waiting ? minutes ?? null : null,
          question: state === 'needs-decision' ? question ?? null : null,
          at,
          afterIdleId: afterIdleId === undefined ? null : afterIdleId ?? REPORT_NO_IDLE,
          episode: nextEpisode(sessionReportMetadataSchema.safeParse(metadata).data ?? null, { state, minutes, at, waitOver, waitingOn: bound }),
          lands: prepared && !prepared.judgedByLead ? true : null,
        },
      },
    } : null), { directory });
    if (!changed) {
      if (prepared) await landings?.discard(prepared);
      throw refuse();
    }
    if (prepared) landings?.insert(prepared);
    else if (FINAL.includes(state)) landings?.withoutLand(contextSessionId);
    if (bound) return { accepted: true, state, waitingOn: bound.map(describeItem), note: 'Accepted. You are woken when one of these ends or is gone. End your turn now.' };
    return { accepted: true, state, note: prepared ? `Accepted. ${landingNote(prepared)}` : 'Accepted. End your turn now.' };
  };

  return { report };
};
