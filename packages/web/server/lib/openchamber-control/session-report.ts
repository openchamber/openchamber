import { z } from 'zod';
import {
  REPORT_MAX_MINUTES,
  REPORT_NO_IDLE,
  REPORT_QUESTION_LIMIT,
  REPORT_STATES,
  REPORT_SUMMARY_LIMIT,
  REPORT_WAITING_FOR_LIMIT,
} from '../dispatch-results/report.js';
import { isOperatorChildSession } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { OpenChamberControlError } from './error.js';
import { REPORT_TOOL } from './actions.js';
import type { ControlInput, StoredSessionMetadata } from './contracts.js';
import type { SessionReport } from '../dispatch-results/report.js';

export type ReportPatch = {
  openchamber: { report: { [Field in keyof Required<SessionReport>]: SessionReport[Field] | null } };
};

export interface SessionReportDependencies {
  updateSessionMetadata: ((sessionId: string, update: (metadata: StoredSessionMetadata | undefined) => ReportPatch | null, options: { directory: string }) => Promise<{ changed: boolean }>) | null;
  readSession: (sessionId: string) => Promise<{ parentID?: unknown; metadata?: unknown; location?: { directory?: unknown } | null | undefined }>;
  readLastIdleId: (sessionId: string) => Promise<string | null | undefined>;
  now?: () => number;
}

const text = (limit: number) => z.string().trim().min(1).max(limit);

const blank = z.union([z.null(), z.string().trim().pipe(z.literal(''))]).transform(() => undefined);

const inputSchema = z.object({
  state: z.string().trim().pipe(z.enum(REPORT_STATES)),
  summary: text(REPORT_SUMMARY_LIMIT),
  waitingFor: blank.or(text(REPORT_WAITING_FOR_LIMIT)).optional(),
  minutes: blank.or(z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)]).pipe(z.number().int().min(1).max(REPORT_MAX_MINUTES))).optional(),
  question: blank.or(text(REPORT_QUESTION_LIMIT)).optional(),
});
const reportFieldSchema = inputSchema.keyof();

const FIELD_RULES = {
  state: `state is required: one of ${REPORT_STATES.join(', ')}`,
  summary: `summary is required: the result or where things stand, in plain words, at most ${REPORT_SUMMARY_LIMIT} characters`,
  waitingFor: `waitingFor is what will wake this session, at most ${REPORT_WAITING_FOR_LIMIT} characters`,
  minutes: `minutes is how long the wait should take, a whole number from 1 to ${REPORT_MAX_MINUTES}`,
  question: `question is the decision you need, in plain text, at most ${REPORT_QUESTION_LIMIT} characters`,
};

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
  return parsed.data;
};

export const createSessionReport = ({ updateSessionMetadata, readSession, readLastIdleId, now = Date.now }: SessionReportDependencies) => {
  const refuse = () => new OpenChamberControlError(`${REPORT_TOOL} is only for a session another agent runs; end your turn with your answer`, 403);

  const report = async (input: ControlInput, contextSessionId: string | null | undefined) => {
    if (!contextSessionId) throw refuse();
    const { state, summary, waitingFor, minutes, question } = parseReport(input);
    if (!updateSessionMetadata) throw new OpenChamberControlError('Reporting a status is not available on this server', 503);
    const session = await readSession(contextSessionId);
    if (asNonEmptyString(session.parentID) || !isOperatorChildSession(session)) throw refuse();
    const directory = asNonEmptyString(session.location?.directory) ?? '';
    const waiting = state === 'waiting';
    const afterIdleId = await readLastIdleId(contextSessionId).catch(() => undefined);
    const { changed } = await updateSessionMetadata(contextSessionId, (metadata) => (isOperatorChildSession({ metadata }) ? {
      openchamber: {
        report: {
          state,
          summary,
          waitingFor: waiting ? waitingFor ?? null : null,
          minutes: waiting ? minutes ?? null : null,
          question: state === 'needs-decision' ? question ?? null : null,
          at: now(),
          afterIdleId: afterIdleId === undefined ? null : afterIdleId ?? REPORT_NO_IDLE,
        },
      },
    } : null), { directory });
    if (!changed) throw refuse();
    return { accepted: true, state, note: 'Accepted. End your turn now.' };
  };

  return { report };
};
