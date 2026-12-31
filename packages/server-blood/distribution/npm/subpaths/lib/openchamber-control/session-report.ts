import { z } from 'zod';
import { binding } from '../../native.js';
import { bindWait, describeItem, type BoundItem } from '../dispatch-results/bound-wait.js';
import { REPORT_MAX_MINUTES, REPORT_STATES, nextEpisode, sessionReportMetadataSchema } from '../dispatch-results/report.js';
import { isOperatorChildSession } from '../session-lineage.js';
import { asNonEmptyString } from '../shared/guards.js';
import { REPORT_TOOL } from './actions.js';
import { OpenChamberControlError } from './error.js';
import type * as API from '../../../contracts/lib/openchamber-control/session-report.js';
export type * from '../../../contracts/lib/openchamber-control/session-report.js';

const text = z.string().trim().min(1);
const blank = z.union([z.null(), z.string().trim().pipe(z.literal(''))]).transform(() => undefined);
const optionalText = blank.or(text).optional();
const wholeMinutes = z.union([z.number(), z.string().trim().regex(/^\d+$/).transform(Number)])
  .pipe(z.number().int().min(1).max(REPORT_MAX_MINUTES));
const schema = z.object({
  state: z.string().trim().pipe(z.enum(REPORT_STATES)),
  summary: text,
  waitingFor: optionalText,
  waitingOn: z.null().transform(() => undefined).or(z.union([
    z.array(text), z.string().transform(value => value.split(/[\s,]+/).filter(Boolean)),
  ])).optional(),
  minutes: blank.or(wholeMinutes).optional(),
  question: optionalText,
  waitOver: blank.or(z.union([z.boolean(), z.enum(['true', 'false']).transform(value => value === 'true')])).optional(),
});
const fieldName = schema.keyof();
type Report = z.infer<typeof schema>;
type Answer = Awaited<ReturnType<ReturnType<typeof API.createSessionReport>['report']>>;
const accept = binding<(error: typeof OpenChamberControlError, tool: string, data: Report | undefined, fields: z.infer<typeof fieldName>[]) =>
  Report>('control.reportRefusal');
const patch = binding<(data: Report, bound: BoundItem[] | null, at: number, idle: string | null | undefined,
  episode: ReturnType<typeof nextEpisode>) => API.ReportPatch>('control.reportPatch');
const reply = binding<(state: Report['state'], bound: string[] | null) => Answer>('control.reportReply');
const refuse = () => new OpenChamberControlError(`${REPORT_TOOL} is only for a session another agent runs; end your turn with your answer`, 403);

export const createSessionReport: typeof API.createSessionReport = ({
  updateSessionMetadata, readSession, readLastIdleId, readWork, now = Date.now,
}) => {
  async function bind(id: string, directory: string, requested: string[] | undefined) {
    const running = await readWork?.(id, directory);
    if (!running) return null;
    const bound = bindWait(requested, running);
    if ('error' in bound) throw new OpenChamberControlError(`${bound.error} Fix it and call ${REPORT_TOOL} again.`, 400);
    return bound.items;
  }
  return {
    async report(input, id) {
      if (!id) throw refuse();
      const parsed = schema.safeParse(input);
      const fields = new Set(parsed.error?.issues.flatMap(issue => fieldName.safeParse(issue.path[0]).data ?? []));
      const data = accept(OpenChamberControlError, REPORT_TOOL, parsed.data, [...fields]);
      if (!updateSessionMetadata) throw new OpenChamberControlError('Reporting a status is not available on this server', 503);
      const session = await readSession(id);
      if (asNonEmptyString(session.parentID) || !isOperatorChildSession(session)) throw refuse();
      const directory = asNonEmptyString(session.location?.directory) ?? '';
      const { state, minutes, waitOver = false } = data;
      const bound = state === 'waiting' ? await bind(id, directory, data.waitingOn) : null;
      const idle = await readLastIdleId(id).then(last => last ?? null, () => undefined);
      const at = now();
      const { changed } = await updateSessionMetadata(id, metadata => {
        if (!isOperatorChildSession({ metadata })) return null;
        const previous = sessionReportMetadataSchema.safeParse(metadata).data ?? null;
        return patch(data, bound, at, idle, nextEpisode(previous, { state, minutes, at, waitOver, waitingOn: bound }));
      }, { directory });
      if (!changed) throw refuse();
      return reply(state, bound?.map(describeItem) ?? null);
    },
  };
};
