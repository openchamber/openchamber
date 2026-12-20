import type { LeadJournal } from './journal.js';
import { evidenceSchema } from './overview.js';

interface Selection {
  id: string;
  reports: string[];
  citations: string[];
  members: Set<string>;
  pools: string[];
}

export function directionEvidence(journal: LeadJournal, owner: string, selections: Selection[]) {
  const pages = new Map<string, ReturnType<typeof evidenceSchema.parse>[]>();
  const links: [string, string, string, string][] = [];
  for (const selection of selections) {
    for (const id of selection.citations) links.push([selection.id, 'id', id, id]);
    for (const id of selection.pools) links.push([selection.id, 'pool', id, id]);
    for (const key of selection.members) links.push([selection.id, 'member', key, key.slice(key.indexOf(':') + 1)]);
    for (const report of selection.reports) {
      const key = report.slice(0, report.lastIndexOf('/'));
      links.push([selection.id, 'report', report, key.slice(key.indexOf(':') + 1)]);
    }
  }
  if (!links.length) return pages;
  const rows = journal.database().all(`WITH links AS MATERIALIZED (
    SELECT json_extract(value,'$[0]') AS track,json_extract(value,'$[1]') AS kind,
      json_extract(value,'$[2]') AS link,json_extract(value,'$[3]') AS target FROM json_each(?)
    ), matches AS (
    SELECT track,sequence FROM links l JOIN lead_facts f ON f.owner=? AND f.id=l.target WHERE l.kind='id'
    UNION SELECT track,sequence FROM links l JOIN lead_facts f ON f.owner=? AND json_extract(f.body,'$.poolId')=l.target WHERE l.kind='pool'
    UNION SELECT track,sequence FROM links l JOIN lead_facts f ON f.owner=? AND json_extract(f.body,'$.sessionId')=l.target
      WHERE l.kind IN ('member','report') AND l.link=COALESCE(json_extract(f.body,'$.machineId')||':','')||l.target||
        CASE WHEN l.kind='report' THEN '/'||json_extract(f.body,'$.assignment.id') ELSE '' END
    ), ranked AS (SELECT track,sequence,ROW_NUMBER() OVER(PARTITION BY track ORDER BY sequence DESC) AS position FROM matches)
    SELECT track,body FROM ranked JOIN lead_facts USING(sequence) WHERE position<=40 ORDER BY sequence DESC`,
  [JSON.stringify(links), owner, owner, owner]);
  for (const { track, body } of rows) {
    const page = pages.get(String(track)) ?? [];
    page.push(evidenceSchema.parse(JSON.parse(String(body))));
    pages.set(String(track), page);
  }
  return pages;
}
