import { z } from 'zod';
import { boundItemSchema, describeItem } from './bound-wait.js';
import type { BoundItem, WatchedItem } from './bound-wait.js';

export const REPORT_STATES = ['done', 'waiting', 'needs-decision', 'failed'] as const;
export const REPORT_MAX_MINUTES = 1440;
export const REPORT_NO_IDLE = '';

const episodeSchema = z.object({
  since: z.number().finite().nonnegative(),
  first: z.number().finite().positive(),
  reports: z.number().int().positive(),
  restarts: z.number().int().nonnegative().optional(),
});
export type WaitEpisode = z.infer<typeof episodeSchema>;

const reportSchema = z.object({
  state: z.enum(REPORT_STATES),
  summary: z.string(),
  waitingFor: z.string().optional(),
  waitingOn: z.array(boundItemSchema).optional(),
  minutes: z.number().finite().positive().optional(),
  question: z.string().optional(),
  at: z.number().finite().nonnegative(),
  afterIdleId: z.string().optional(),
  episode: episodeSchema.optional().catch(undefined),
  lands: z.literal(true).optional().catch(undefined),
});

export const waitNoteSchema = z.object({
  since: z.number().finite().nonnegative(),
  at: z.number().finite().nonnegative(),
  minutes: z.number().finite().positive(),
  first: z.number().finite().positive(),
  reports: z.number().int().positive(),
  waitingFor: z.string(),
  escalated: z.literal(true).optional(),
});
export type WaitNote = z.infer<typeof waitNoteSchema>;

export type SessionReport = Omit<z.infer<typeof reportSchema>, 'afterIdleId'> & { afterIdleId?: string | null | undefined };

export const sessionReportMetadataSchema = z.object({ openchamber: z.object({ report: reportSchema }) })
  .transform(({ openchamber: { report } }): SessionReport => (report.afterIdleId === REPORT_NO_IDLE ? { ...report, afterIdleId: null } : report));

const EPISODE_RESTARTS = 2;

const waitsForNewWork = (previous: SessionReport | null, items: BoundItem[] | null | undefined) => {
  const before = new Set(previous?.waitingOn?.map(({ id }) => id));
  return before.size > 0 && Boolean(items?.length) && !items?.some(({ id }) => before.has(id));
};

type EpisodeReport = Pick<SessionReport, 'state' | 'minutes' | 'at'> & { waitOver: boolean; waitingOn?: BoundItem[] | null | undefined };

export const nextEpisode = (previous: SessionReport | null, { state, minutes, at, waitOver, waitingOn }: EpisodeReport): WaitEpisode | null => {
  if (state === 'done' || state === 'failed') return null;
  const going = waitOver ? undefined : previous?.episode;
  if (state === 'needs-decision' || minutes === undefined) return going ?? null;
  if (going) {
    const { restarts = 0 } = going;
    if (restarts < EPISODE_RESTARTS && waitsForNewWork(previous, waitingOn)) return { since: at, first: minutes, reports: 1, restarts: restarts + 1 };
    return { ...going, reports: going.reports + 1 };
  }
  const heldByFollowerOnly = previous?.state === 'waiting' && !waitOver;
  return heldByFollowerOnly ? null : { since: at, first: minutes, reports: 1, restarts: 0 };
};

export type ListedReport = Omit<SessionReport, 'afterIdleId' | 'episode' | 'waitingOn' | 'lands'> & { waitingOn?: string[] };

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
