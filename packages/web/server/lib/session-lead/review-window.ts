import { z } from 'zod';
import { shownEvidenceId, shownId } from '../pools/names.js';
import type { LeadJournal } from './journal.js';
import { evidenceSchema } from './overview.js';
import type { PageRequest } from './review-contract.js';

const PAGE = 5;
export const REVIEW_PAGE_LIMIT = 6500;
const compact = (value: string) => value.length > 750 ? `${value.slice(0, 749)}…` : value;
const report = (value: z.infer<typeof evidenceSchema>) => ({
  id: shownEvidenceId(value.id), source: value.source === 'pool' ? 'squad' : value.source, state: value.state, at: value.at, sessionId: value.sessionId,
  machineId: value.machineId, text: compact(value.text), squadId: value.poolId && shownId(value.poolId),
});
export function reviewWindow(journal: LeadJournal, owner: string, through: number, end: number) {
  const db = journal.database();
  const start = z.number().nullish().parse(db.get('SELECT windowStart FROM lead_strategy WHERE owner=?', [owner])?.windowStart);
  const since = start ?? 0;
  const interval = `owner=? AND sequence<=? AND json_extract(body,'$.at') BETWEEN ? AND ?`;
  const bounds = [owner, through, since, end];
  const counts = db.all(`SELECT REPLACE(json_extract(body,'$.source'),'pool','squad') AS source,json_extract(body,'$.state') AS state,
    COUNT(*) AS n FROM lead_facts WHERE ${interval} GROUP BY source,state`, bounds);
  const queue = db.get(`WITH changes AS (SELECT json_extract(body,'$.queue.done') AS done,
    json_extract(body,'$.queue.blocked') AS blocked,json_extract(body,'$.poolId') AS pool FROM lead_facts
    WHERE ${interval} AND json_extract(body,'$.source')='pool')
    SELECT COUNT(*) AS squads,SUM(progress) AS observedCompletions,MAX(blocked) AS maxBlockedInOneSquad FROM
    (SELECT pool,MAX(done)-MIN(done) AS progress,MAX(blocked) AS blocked FROM changes GROUP BY pool)`, bounds);
  const sessions = db.get(`SELECT COUNT(DISTINCT CASE WHEN member NOT LIKE 'job:%' AND member NOT LIKE 'pool:%' THEN member END) AS executingSessions,
    COUNT(DISTINCT CASE WHEN member LIKE 'job:%' THEN member END) AS backgroundOwners,
    SUM(CASE WHEN member LIKE 'job:%' THEN MIN(ended,?)-MAX(started,?) ELSE 0 END) AS backgroundJobMsSummed
    FROM lead_intervals WHERE owner=? AND started<? AND ended>?`, [end, since, owner, end, since]);
  const episodes = `WITH reports AS (
    SELECT body,json_extract(body,'$.at') AS at,json_extract(body,'$.state') AS state,
      COALESCE(json_extract(body,'$.machineId')||':','')||json_extract(body,'$.sessionId') AS member,sequence
    FROM lead_facts WHERE owner=? AND sequence<=? AND json_extract(body,'$.source')='session' AND json_extract(body,'$.at')<=?
  ), groups AS (
    SELECT *, SUM(state!='waiting') OVER(PARTITION BY member ORDER BY at,sequence) AS episode,
      MIN(CASE WHEN state!='waiting' THEN at END) OVER(PARTITION BY member ORDER BY at,sequence ROWS BETWEEN CURRENT ROW AND UNBOUNDED FOLLOWING) AS closed FROM reports
  ), spans AS (
    SELECT member,episode,closed,MIN(at) AS first,MAX(at) AS last,MIN(sequence) AS firstSeq,COUNT(*) AS repeats FROM groups WHERE state='waiting' GROUP BY member,episode
  )`;
  const rows = db.all(`${episodes}, relevant AS MATERIALIZED (
    SELECT * FROM spans WHERE closed IS NULL OR closed>=?
  ), totals AS (SELECT COUNT(*) AS episodes,MAX(repeats) AS maxReportsInOneEpisode,
    MAX(last-first) AS longestSpanBetweenWaitingReportsMs,MAX(closed-MAX(first,?)) AS longestClosedStatusMs,
    MAX(CASE WHEN closed IS NULL THEN ?-first END) AS oldestUnresolvedStatusAgeMs
    FROM relevant), longest AS (SELECT * FROM relevant ORDER BY COALESCE(closed,?)-first DESC LIMIT 6)
    SELECT totals.*,body,first,last,closed,repeats FROM totals LEFT JOIN longest ON true
    LEFT JOIN lead_facts ON sequence=firstSeq ORDER BY COALESCE(closed,?)-first DESC`,
  [owner, through, end, since, since, end, end, end]);
  const { episodes: count, maxReportsInOneEpisode, longestSpanBetweenWaitingReportsMs, longestClosedStatusMs, oldestUnresolvedStatusAgeMs } = rows[0] ?? {};
  const waits = { episodes: count, maxReportsInOneEpisode, longestSpanBetweenWaitingReportsMs, longestClosedStatusMs, oldestUnresolvedStatusAgeMs };
  const starts = rows.filter(({ body }) => body != null)
    .map(({ body, first, last, closed, repeats }) => {
      const row = report(evidenceSchema.parse(JSON.parse(String(body))));
      return { ...row, text: row.text.slice(0, 320), first, last, closed, repeats };
    });
  const snapshot = { since: start ?? null, until: end, counts, sessions, queue, waits,
    interpretation: 'Wall timestamps are observations. Waiting status lasts until the next non-wait report; not proof of continuous inactivity. Unresolved age is not elapsed work. Missing history is unknown. Job milliseconds overlap. Queue progress is change between observed snapshots.' };
  const read = ({ read, order, offset }: PageRequest) => {
    const direction = order === 'oldest' ? 'ASC' : 'DESC';
    if (read === 'advice' || read === 'decisions') {
      const table = read === 'advice' ? 'lead_reviews' : 'lead_decisions';
      const timestamp = read === 'advice' ? 'at' : "json_extract(body,'$.at')";
      const content = read === 'decisions' ? "json_remove(body,'$.directionId')" : 'body';
      const rows = db.all(`SELECT id,${timestamp} AS at,${content} AS body FROM ${table} WHERE owner=? AND ${timestamp}<=?
        ORDER BY ${timestamp} ${direction},rowid ${direction} LIMIT ? OFFSET ?`, [owner, end, PAGE + 1, offset]);
      return { rows: rows.slice(0, PAGE).map(({ id, at, body }) => ({ id, at, excerpt: compact(String(body)) })),
        next: rows.length > PAGE ? offset + PAGE : null, reports: [] };
    }
    const filter = read === 'evidence' ? '' : `AND json_extract(body,'$.source')='session'${read === 'waiting' ? " AND json_extract(body,'$.state')='waiting'" : ''}`;
    const rows = db.all(`SELECT body FROM lead_facts WHERE ${interval} ${filter}
      ORDER BY json_extract(body,'$.at') ${direction},sequence ${direction} LIMIT ? OFFSET ?`, [...bounds, PAGE + 1, offset]);
    return { reports: rows.slice(0, PAGE).map(({ body }) => report(evidenceSchema.parse(JSON.parse(String(body))))),
      next: rows.length > PAGE ? offset + PAGE : null };
  };
  return { snapshot, read, starts };
}
