import { z } from 'zod';
import { poolDemand } from '../pools/review.js';
import { shownEvidenceId } from '../pools/names.js';
import type { LeadJournal } from './journal.js';
import type { createLeadOverview } from './overview.js';

import { reviewWindow } from './review-window.js';
import { reviewResult, type PageRequest } from './review-contract.js';
type Inputs = ReturnType<ReturnType<typeof createLeadOverview>['inputs']>;
export type ReviewActivity = { waitingForHuman: number; executing: number; observedBackgroundOwners?: number; localJobSnapshot?: string; remoteJobs?: string };
export function reviewContext(journal: LeadJournal, owner: string, goal: string | null, { evidence, pools, stale, through }: Inputs, end = Date.now(), activity?: ReviewActivity) {
  const db = journal.database();
  const window = reviewWindow(journal, owner, through ?? 0, end);
  const original = z.string().optional().parse(db.get('SELECT brief FROM lead_objectives WHERE owner=?', [owner])?.brief);
  const decisions = journal.page(owner, undefined, true).decisions.slice(0, 5).map(({ id, authority, topic, decision, reason, note, directionId }) =>
    ({ id, authority, topic, decision: decision.slice(0, 600), reason: reason?.slice(0, 400), note: note?.slice(0, 400), directionId }));
  const scoped = pools.filter((pool) => pool.state !== 'done' && pool.state !== 'stopped').slice(0, 12).map(({ poolId, goal, revision, state, running, blocked, done, total }) => ({
    id: shownEvidenceId(`pool:${poolId}:${revision}`), goal: goal.slice(0, 400), state, running, blocked, done, total,
    demand: stale ? null : poolDemand(db, owner, poolId, revision),
  }));
  const reports = evidence.slice(0, 3).map(({ id, source, state, at, text, sessionId, machineId }) => ({ id: shownEvidenceId(id), source: source === 'pool' ? 'squad' : source, state, at, text: text.slice(0, 400), sessionId, machineId }));
  const ids = new Set([...reports, ...scoped, ...window.starts].map(({ id }) => id));
  const objective = [goal, ...decisions.filter((d) => d.authority === 'user').map((d) => d.decision)];
  const accept = (input: z.infer<typeof reviewResult>) => {
    const parsed = reviewResult.parse(input);
    return { recommendations: parsed.recommendations.filter(({ kind, evidenceIds, objectiveQuote, taskKey, feasibilityQuote }) => {
      if (!goal || !evidenceIds.every((id) => ids.has(id))) return false;
      if (kind === 'method') return true;
      if (kind === 'waiting') return window.starts.some((start) => evidenceIds.includes(start.id)
        && reports.some((row) => row.at > start.at && row.sessionId === start.sessionId && row.machineId === start.machineId && evidenceIds.includes(row.id)));
      return objectiveQuote && objective.some((value) => value?.includes(objectiveQuote))
        && scoped.some((pool) => evidenceIds.includes(pool.id) && pool.demand?.candidates.some(({ key }) => key === taskKey))
        && feasibilityQuote && reports.some((report) => report.source === 'session' && evidenceIds.includes(report.id) && report.text.includes(feasibilityQuote));
    }) };
  };
  return {
    get ids() { return [...ids]; }, accept,
    read: (query: PageRequest) => {
      const page = window.read(query);
      for (const row of page.reports) {
        ids.add(row.id);
        reports.push(row);
      }
      return JSON.stringify({ source: query.read, ...page });
    },
    prompt: JSON.stringify({ interval: window.snapshot, waitingStarts: window.starts, activity, originalObjective: original && original !== goal?.trim() ? original.slice(0, 4500) : null, goal, decisions,
      partialSources: stale, squads: scoped, evidence: reports }),
  };
}
