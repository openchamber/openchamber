import { z } from 'zod';
import { poolDemand } from '../pools/review.js';
import { shownEvidenceId } from '../pools/names.js';
import type { LeadJournal } from './journal.js';
import type { createLeadOverview } from './overview.js';
import { boardText, BOARD_LIMIT } from '../work-board/render.js';
import { briefDirection } from './brief-document.js';
import { publishedText, type PublishedMessage, type SummaryFacts } from './summary.js';
import { reviewWindow, REVIEW_PAGE_LIMIT } from './review-window.js';
import { reviewResult, type PageRequest } from './review-contract.js';

const PROMPT_LIMIT = 48_000;
type Inputs = ReturnType<ReturnType<typeof createLeadOverview>['inputs']>;
export type ReviewActivity = { waitingForHuman: number; executing: number; observedBackgroundOwners?: number; localJobSnapshot?: string; remoteJobs?: string };
const excerpt = (text: string, limit: number) => {
  if (text.length <= limit && JSON.stringify(text).length <= limit + 2) return text;
  for (let half = Math.floor((limit - 5) / 2); half > 0; half = Math.floor(half * 0.8)) {
    const part = `${text.slice(0, half)}\n…\n${text.slice(-half)}`;
    if (JSON.stringify(part).length <= limit + 2) return part;
  }
  return '…';
};

export async function reviewRecords({ board, published, questions }: SummaryFacts, rules: string | null | undefined,
  read: (id: string) => Promise<PublishedMessage>) {
  const replies = await Promise.allSettled(published.map(async id => {
    if (id.length > 250) throw new Error('Published reply ID exceeds the citation limit');
    const { at, text } = publishedText(id, await read(id));
    return { id, at, text: excerpt(text, 600) };
  }));
  return {
    board: { id: `board:${board.at}`, at: board.at, text: excerpt(boardText(board), BOARD_LIMIT), spend: board.spend },
    teamRules: rules ? excerpt(rules, 2400) : null,
    openQuestions: questions.slice(0, 12).map(({ title, question, at }, index) =>
      ({ id: `question:${at}:${index}`, at, title: excerpt(title, 80), question: excerpt(question, 160) })),
    publishedReplies: replies.flatMap(reply => reply.status === 'fulfilled' ? [reply.value] : []),
    partialSources: !board.complete || board.unread.length > 0 || rules === undefined || replies.some(reply => reply.status === 'rejected'),
  };
}

export function reviewContext(journal: LeadJournal, owner: string, brief: string | null, { evidence, pools, stale, through }: Inputs,
  end = Date.now(), activity?: ReviewActivity, records?: Awaited<ReturnType<typeof reviewRecords>>) {
  const db = journal.database();
  const window = reviewWindow(journal, owner, through ?? 0, end);
  const original = briefDirection(z.string().parse(db.get('SELECT brief FROM lead_objectives WHERE owner=?', [owner])?.brief ?? '')).trim();
  const goal = brief ? excerpt(brief, 12000) : null;
  const decisions = journal.page(owner, undefined, true).decisions.slice(0, 5).map(({ id, at, authority, topic, decision, reason, note }) =>
    ({ id, at, authority, topic: excerpt(topic, 200), decision: excerpt(decision, 600), reason: reason && excerpt(reason, 400), note: note && excerpt(note, 400) }));
  const open = pools.filter((pool) => pool.state !== 'done' && pool.state !== 'stopped');
  const scoped = open.slice(0, 12).map(({ poolId, goal, revision, state, running, blocked, done, total }) => ({
    id: shownEvidenceId(`pool:${poolId}:${revision}`), goal: goal.slice(0, 400), state, running, blocked, done, total,
    demand: stale ? null : poolDemand(db, owner, poolId, revision),
  }));
  const reports = evidence.slice(0, 3).map(({ id, source, state, at, text, sessionId, machineId }) => ({ id: shownEvidenceId(id), source: source === 'pool' ? 'squad' : source, state, at, text: text.slice(0, 400), sessionId, machineId }));
  const data = { interval: window.snapshot, waitingStarts: window.starts, activity,
    originalObjective: original && original !== brief?.trim() ? excerpt(original, 4500) : null, goal, decisions,
    ...records, partialSources: stale || !!records?.partialSources, squads: scoped, evidence: reports, omittedSquads: open.length };
  let excess = JSON.stringify(data).length - PROMPT_LIMIT;
  const trim = (rows: unknown[]) => {
    while (rows.length && excess > 0) excess -= JSON.stringify(rows.pop()).length;
  };
  for (const squad of [...scoped].reverse()) {
    if (excess <= 0) break;
    if (squad.demand) trim(squad.demand.candidates);
  }
  trim(scoped);
  data.omittedSquads = open.length - scoped.length;
  if (excess > 0 && data.originalObjective) {
    data.originalObjective = null;
    excess = JSON.stringify(data).length - PROMPT_LIMIT;
  }
  trim(decisions);
  trim(window.starts);
  trim(reports);
  const ids = new Set([...reports, ...scoped, ...window.starts].map(({ id }) => id));
  if (records) {
    ids.add(records.board.id);
    for (const question of records.openQuestions) ids.add(question.id);
    for (const reply of records.publishedReplies) ids.add(reply.id);
  }
  for (const decision of decisions) ids.add(decision.id);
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
    evidence: (report: z.infer<typeof reviewResult>) => {
      const cited = new Set(report.recommendations.flatMap(item => item.evidenceIds));
      const sources = [
        ...(records ? [{ id: records.board.id, kind: 'board' }] : []),
        ...records?.openQuestions.map(({ id, question }) => ({ id, kind: 'question', text: question })) ?? [],
        ...records?.publishedReplies.map(({ id, text }) => ({ id, kind: 'reply', text })) ?? [],
        ...scoped.map(({ id, goal }) => ({ id, kind: 'squad', text: goal })),
      ].filter(item => cited.has(item.id));
      return { ids: [...ids], sources };
    },
    read: (query: PageRequest) => {
      const page = window.read(query);
      const rows = page.rows ?? page.reports;
      const serialize = () => JSON.stringify({ source: query.read, ...page });
      while (rows.length && serialize().length > REVIEW_PAGE_LIMIT) {
        rows.pop();
        page.next = rows.length ? query.offset + rows.length : null;
      }
      for (const row of page.reports) {
        ids.add(row.id);
        reports.push(row);
      }
      if (query.read === 'decisions') for (const row of page.rows ?? []) ids.add(String(row.id));
      return serialize();
    },
    prompt: JSON.stringify(data),
  };
}
