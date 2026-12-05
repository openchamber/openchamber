import { z } from 'zod';

export const REPORT_STATES = ['done', 'waiting', 'needs-decision', 'failed'] as const;
export const REPORT_SUMMARY_LIMIT = 600;
export const REPORT_WAITING_FOR_LIMIT = 200;
export const REPORT_QUESTION_LIMIT = 600;
export const REPORT_MAX_MINUTES = 1440;
export const REPORT_NO_IDLE = '';

const reportSchema = z.object({
  state: z.enum(REPORT_STATES),
  summary: z.string(),
  waitingFor: z.string().optional(),
  minutes: z.number().finite().positive().optional(),
  question: z.string().optional(),
  at: z.number().finite().nonnegative(),
  afterIdleId: z.string().optional(),
});

export type SessionReport = Omit<z.infer<typeof reportSchema>, 'afterIdleId'> & { afterIdleId?: string | null | undefined };

export const sessionReportMetadataSchema = z.object({ openchamber: z.object({ report: reportSchema }) })
  .transform(({ openchamber: { report } }): SessionReport => (report.afterIdleId === REPORT_NO_IDLE ? { ...report, afterIdleId: null } : report));

export const reportForSessionList = (report: SessionReport): Omit<SessionReport, 'afterIdleId'> => {
  const shown = { ...report };
  delete shown.afterIdleId;
  return shown;
};

export type SessionReportState = SessionReport['state'];
