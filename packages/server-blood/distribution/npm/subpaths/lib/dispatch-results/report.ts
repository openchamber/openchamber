import { z } from 'zod';
import { binding } from '../../native.js';
import { boundItemSchema, describeItem, watchedItemSchema } from './bound-wait.js';
import type * as API from '../../../contracts/lib/dispatch-results/report.js';
export type { WaitEpisode, WaitNote, SessionReport, ListedReport, SessionReportState } from '../../../contracts/lib/dispatch-results/report.js';

export const REPORT_STATES = ['done', 'waiting', 'needs-decision', 'failed'] as const;
export const REPORT_MAX_MINUTES = 1440;
export const REPORT_NO_IDLE = '';
const at = z.number().finite().nonnegative();
const minutes = z.number().finite().positive().optional();
const reports = z.number().int().positive();
const episode = z.object({ since: at, first: minutes, reports });
const report = z.object({
  state: z.enum(REPORT_STATES), summary: z.string(), waitingFor: z.string().optional(),
  waitingOn: z.array(boundItemSchema).optional(), minutes, question: z.string().optional(), at,
  afterIdleId: z.string().optional(), episode: episode.optional().catch(undefined),
});
export const waitNoteSchema = z.object({
  since: at, at, minutes, first: minutes, on: z.array(watchedItemSchema.omit({ file: true, directory: true })).optional(),
  reports, waitingFor: z.string(), escalated: z.literal(true).optional(),
});
export const sessionReportMetadataSchema = z.object({ openchamber: z.object({ report }) })
  .transform(({ openchamber }): API.SessionReport => {
    const current = openchamber.report;
    return current.afterIdleId === REPORT_NO_IDLE ? { ...current, afterIdleId: null } : current;
  });
export const nextEpisode = binding<typeof API.nextEpisode>('dispatch.episode');
export const reportForSessionList: typeof API.reportForSessionList = (current, watched = null) => {
  const { state, summary, at: time, waitingOn } = current;
  const result: API.ListedReport = { state, summary, at: time };
  if (current.waitingFor !== undefined) result.waitingFor = current.waitingFor;
  if (current.minutes !== undefined) result.minutes = current.minutes;
  if (current.question !== undefined) result.question = current.question;
  if (waitingOn) result.waitingOn = waitingOn.map(row => {
    const ended = watched?.some(item => item.id === row.id && item.ended);
    return `${describeItem(row)}: ${ended ? 'ended' : 'running'}`;
  });
  return result;
};
