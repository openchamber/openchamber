import { z } from 'zod';
import { boundItemSchema, describeItem } from './bound-wait.js';
import type { WatchedItem } from './bound-wait.js';

export const REPORT_STATES = ['done', 'waiting', 'needs-decision', 'failed'] as const;
export const REPORT_MAX_MINUTES = 1440;
export const REPORT_NO_IDLE = '';

const reportSchema = z.object({
  state: z.enum(REPORT_STATES),
  summary: z.string(),
  waitingFor: z.string().optional(),
  waitingOn: z.array(boundItemSchema).optional(),
  minutes: z.number().finite().positive().optional(),
  question: z.string().optional(),
  at: z.number().finite().nonnegative(),
  afterIdleId: z.string().optional(),
});

export type SessionReport = Omit<z.infer<typeof reportSchema>, 'afterIdleId'> & { afterIdleId?: string | null | undefined };

export const sessionReportMetadataSchema = z.object({ openchamber: z.object({ report: reportSchema }) })
  .transform(({ openchamber: { report } }): SessionReport => (report.afterIdleId === REPORT_NO_IDLE ? { ...report, afterIdleId: null } : report));

export type ListedReport = Omit<SessionReport, 'afterIdleId' | 'waitingOn'> & { waitingOn?: string[] };

export const reportForSessionList = (report: SessionReport, watched: WatchedItem[] | null = null): ListedReport => {
  const shown: ListedReport = { state: report.state, summary: report.summary, at: report.at };
  if (report.waitingFor !== undefined) shown.waitingFor = report.waitingFor;
  if (report.minutes !== undefined) shown.minutes = report.minutes;
  if (report.question !== undefined) shown.question = report.question;
  const ended = (id: string) => watched?.some((item) => item.id === id && item.ended) === true;
  if (report.waitingOn) shown.waitingOn = report.waitingOn.map((item) => `${describeItem(item)}: ${ended(item.id) ? 'ended' : 'running'}`);
  return shown;
};

export type SessionReportState = SessionReport['state'];
