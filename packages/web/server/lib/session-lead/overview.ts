import { z } from 'zod';
import { REPORT_STATES, waitNoteSchema } from '../dispatch-results/report.js';
import { proseLanguage, publishedText, summaryChanges, summaryLeak, summaryPrompt, type PublishedMessage, type SummaryFacts } from './summary.js';
import { assignmentSchema } from '../dispatch-results/assignment.js';
import { dispatchResultBody, type DispatchResultMessage } from '../dispatch-results/message.js';
import { getTrustRefusal } from '../small-model/client.js';
import { configuredModelChanged, ConfiguredSmallModelError, generateSmallModelText } from '../small-model/index.js';
import type { LeadJournal } from './journal.js';
import { DEFAULT_LANGUAGE, type Language } from '../walkthrough/languages.js';

const COOLDOWN = 15 * 60_000;
const DISCOVERY_RETRY = 30_000;
const count = z.number().int().nonnegative();
const poolSchema = z.object({
  poolId: z.string(), goal: z.string(), state: z.string(), revision: count, closedAt: count.optional(),
  total: count, done: count, running: count, blocked: count, queued: count.optional(),
  issues: count.optional(), updatedAt: count.optional(),
  startedAt: count.optional(), tokens: count.optional(),
  title: z.string().optional(), summary: z.string().optional(), accepted: count.optional(),
  outcome: z.enum(['pass', 'fail', 'blocked', 'ready', 'partial']).optional(),
  followUps: z.array(z.object({
    key: z.string(), title: z.string().optional(),
    followUp: z.object({ squadId: z.string(), key: z.string(), attempt: count, findingId: z.string() }),
  })).optional(),
});
export type LeadPool = z.infer<typeof poolSchema>;
export const evidenceSchema = z.object({
  assignment: assignmentSchema.optional(),
  lastReply: z.string().optional(),
  wait: waitNoteSchema.optional(),
  id: z.string(), at: count, source: z.enum(['session', 'quota', 'pool']), state: z.string(), text: z.string(),
  sessionId: z.string().optional(), title: z.string().optional(), machine: z.string().optional(), machineId: z.string().optional(),
  poolId: z.string().optional(), watchId: z.string().optional(), batchId: z.string().optional(),
  queue: z.object({ done: count, total: count, running: count, blocked: count }).optional(),
}).transform((item) => {
  const header = `Status: ${item.state}\n`;
  if (item.source === 'session' && REPORT_STATES.some((state) => state === item.state) && item.text.startsWith(header)) {
    item.text = item.text.slice(header.length);
  }
  return item;
});
type Evidence = z.infer<typeof evidenceSchema>;
const summarySchema = z.object({
  attempted: count, generated: count.nullable(), summary: z.string(), through: count,
  basis: z.string().nullish(),
  error: z.enum(['unavailable', 'trust', 'failed']).nullable(),
  reason: z.enum(['not-configured', 'no-response']).nullable(),
  choice: z.string().nullable(), retry: count.nullable(),
});
type Summary = z.infer<typeof summarySchema>;
const nextAttempt = (saved: Summary) => saved.retry ?? saved.attempted + COOLDOWN;
export type OverviewLocale = string;

export interface OverviewSources {
  listPools: (owner: string) => readonly LeadPool[];
  readWatch: (owner: string, afterSeq: number) => readonly { seq: number; id: string; at: number; state: string; text: string; watchId: string }[];
}
interface Options extends OverviewSources {
  journal: LeadJournal;
  clock: (owner: string) => { active: boolean; activeMs: number };
  eligible: (owner: string) => boolean;
  identity?: (owner: string) => string | undefined;
  now?: () => number;
  generate?: typeof generateSmallModelText;
  saveRecap?: (owner: string, directory: string, signal: AbortSignal) => Promise<void>;
  readReply: (owner: string, directory: string, id: string, signal: AbortSignal) => Promise<PublishedMessage>;
  readUserLanguage?: (owner: string, directory: string, signal: AbortSignal) => Promise<Language | undefined>;
}

export function createLeadOverview({ journal, listPools, readWatch, readReply, readUserLanguage, clock, eligible, identity, saveRecap, now = Date.now, generate = generateSmallModelText }: Options) {
  const flights = new Map<string, { controller: AbortController; done: Promise<void> }>();
  const db = journal.database;
  const fact = (owner: string, value: Evidence) => {
    db().run('INSERT INTO lead_facts(owner,id,body) VALUES(?,?,?) ON CONFLICT(owner,id) DO NOTHING',
      [owner, value.id, JSON.stringify(value)]);
  };
  const recordReport = (owner: string, id: string, message: DispatchResultMessage) => {
    const { sessionID, title, origin, status, state } = message.metadata;
    fact(owner, {
      id, at: now(), source: 'session', sessionId: sessionID, state: status ?? state,
      text: dispatchResultBody(message.text), title, machine: origin?.name, machineId: origin?.id, assignment: message.metadata.assignment,
      wait: message.metadata.wait,
      lastReply: message.metadata.lastReply,
    });
    return db().get('SELECT changes() AS inserted')?.inserted === 1;
  };
  const syncPools = (owner: string, update?: LeadPool) => {
    const pools = update ? [poolSchema.parse(update)] : poolSchema.array().parse(listPools(owner));
    const rows = update
      ? db().all('SELECT id,body FROM lead_pool_rows WHERE owner=? AND id=?', [owner, update.poolId])
      : db().all('SELECT id,body FROM lead_pool_rows WHERE owner=?', [owner]);
    const stored = new Map(rows.map(row => [String(row.id), row.body]));
    const changes = pools.filter(pool => {
      const previous = stored.get(pool.poolId);
      stored.delete(pool.poolId);
      return previous !== JSON.stringify(pool);
    });
    if (!changes.length && !stored.size) return { pools, changed: false };
    db().transaction(() => {
      for (const id of stored.keys()) db().run('DELETE FROM lead_pool_rows WHERE owner=? AND id=?', [owner, id]);
      for (const pool of changes) {
        fact(owner, {
          id: `pool:${pool.poolId}:${pool.revision}`, at: now(), source: 'pool',
          poolId: pool.poolId, state: pool.state, title: pool.title || pool.goal,
          queue: { done: pool.done, total: pool.total, running: pool.running, blocked: pool.blocked },
          text: `${pool.done}/${pool.total} done, ${pool.running} running, ${pool.blocked} blocked`,
        });
      }
      for (const pool of changes.reverse()) db().run(`INSERT INTO lead_pool_rows(owner,id,body) VALUES(?,?,?)
        ON CONFLICT(owner,id) DO UPDATE SET body=excluded.body`, [owner, pool.poolId, JSON.stringify(pool)]);
    });
    return { pools, changed: true };
  };
  const poolInput = (owner: string) => {
    try {
      return { pools: syncPools(owner).pools, stale: false };
    } catch {
      const pools = db().all('SELECT body FROM lead_pool_rows WHERE owner=? ORDER BY rowid DESC', [owner])
        .map(row => poolSchema.parse(JSON.parse(z.string().parse(row.body))));
      return { pools, stale: true };
    }
  };
  const recent = new Map<string, { through: number; evidence: Evidence[] }>();
  const inputs = (owner: string) => {
    const pool = poolInput(owner);
    const pools = pool.pools;
    let stale = pool.stale;
    try {
      let cursor = count.parse(db().get('SELECT cursor FROM lead_quota_cursors WHERE owner=?', [owner])?.cursor ?? 0);
      for (;;) {
        const events = readWatch(owner, cursor);
        const last = events.at(-1);
        if (!last) break;
        if (last.seq <= cursor) throw new Error('Watch did not advance');
        db().transaction(() => {
          for (const event of events) {
            fact(owner, evidenceSchema.parse({ ...event, source: 'quota', id: `quota:${event.id}`, text: event.text.slice(0, 1000) }));
          }
          db().run('INSERT OR REPLACE INTO lead_quota_cursors(owner,cursor) VALUES(?,?)', [owner, last.seq]);
        });
        cursor = last.seq;
        if (events.length < 40) break;
      }
    } catch {
      stale = true;
    }
    const through = count.parse(db().get('SELECT MAX(sequence) AS seq FROM lead_facts WHERE owner=?', [owner])?.seq ?? 0);
    let page = recent.get(owner);
    if (!page || page.through !== through) {
      const rows = db().all("SELECT body FROM lead_facts WHERE owner=? ORDER BY json_extract(body,'$.at') DESC,sequence DESC LIMIT 40", [owner]);
      page = { through, evidence: rows.map(({ body }) => evidenceSchema.parse(JSON.parse(z.string().parse(body)))) };
      recent.delete(owner);
      if (rows.reduce((size, row) => size + String(row.body).length, 0) <= 500_000) recent.set(owner, page);
      if (recent.size > 4) recent.delete(recent.keys().next().value ?? '');
    }
    const evidence = page.evidence;
    const row = db().get(`SELECT s.*, f.reason, f.choice, f.retry FROM lead_summaries s
      LEFT JOIN lead_summary_failures f ON f.owner=s.owner AND f.attempted=s.attempted AND s.error IS NOT NULL
      WHERE s.owner=?`, [owner]);
    const saved = row ? summarySchema.parse(row) : null;
    return { stale, pools, evidence, through, saved };
  };
  const summaryInput = (owner: string, { saved, pools }: ReturnType<typeof inputs>, facts: SummaryFacts, language: Language) => {
    const sequence = Number(db().get('SELECT MAX(sequence) AS seq FROM lead_decisions WHERE owner=?', [owner])?.seq ?? 0);
    const repair = saved?.generated != null && (!saved.summary.trim() || Boolean(summaryLeak(saved.summary)));
    const changes = summaryChanges(facts, sequence, language, repair ? null : saved?.basis, pools);
    return { ...changes, repair, needed: repair ? saved?.basis !== `rejected:${changes.basis}` : changes.needed };
  };
  const overview = (owner: string, before: number | undefined, facts: SummaryFacts, language: Language = DEFAULT_LANGUAGE) => {
    const snapshot = inputs(owner);
    const { evidence, pools, saved } = snapshot;
    const stale = snapshot.stale || !facts.board.complete || facts.board.unread.length > 0;
    const { changed, needed } = summaryInput(owner, snapshot, facts, language);
    const history = journal.page(owner, before);
    return {
      sessionId: owner, ...clock(owner), ...history, stale, pools, evidence,
      updatedAt: Math.max(saved?.generated ?? 0, ...evidence.map((item) => item.at), history.decisions[0]?.at ?? 0),
      summary: saved?.summary ?? '', summaryAt: saved?.generated ?? null,
      summaryOutdated: Boolean(saved?.summary && (stale || changed)),
      refresh: {
        running: flights.has(owner), needed,
        nextAllowedAt: saved ? nextAttempt(saved) : null, error: saved?.error ?? null,
        reason: saved?.reason ?? undefined,
      },
    };
  };
  const summarize = async (owner: string, directory: string, signal: AbortSignal, facts: SummaryFacts, language: Language) => {
    const snapshot = inputs(owner);
    const { through, saved, stale } = snapshot;
    const started = now();
    const session = identity?.(owner);
    const ownsAttempt = () => !signal.aborted && eligible(owner) && identity?.(owner) === session;
    if (!directory || !eligible(owner) || stale) return;
    const changes = summaryInput(owner, snapshot, facts, language);
    if (!changes.needed || !facts.board.complete || facts.board.unread.length) return;
    if (saved && started < nextAttempt(saved)) {
      if (!saved.choice || !await configuredModelChanged(directory, saved.choice, signal).catch(() => false)) return;
      if (!ownsAttempt()) return;
    }
    const attempted = Math.max(started, (saved?.attempted ?? -1) + 1);
    db().run(`INSERT INTO lead_summaries(owner,attempted,error) VALUES(?,?,'failed')
      ON CONFLICT(owner) DO UPDATE SET attempted=excluded.attempted,error='failed'
      WHERE lead_summaries.attempted=?`, [owner, attempted, saved?.attempted ?? null]);
    if (db().get('SELECT changes() AS claimed')?.claimed !== 1) return;
    let failure: Summary['error'] = 'failed';
    let reason: Summary['reason'] = null;
    let choice: string | null = null;
    let requested = false;
    try {
      const choices = journal.page(owner, undefined, true).decisions;
      const read = async (id: string) => publishedText(id, await readReply(owner, directory, id, signal));
      const replies = changes.replies.length ? await Promise.all(changes.replies.map(read)) : [];
      let target = readUserLanguage ? await readUserLanguage(owner, directory, signal).catch(() => undefined) : undefined;
      if (!target) {
        const latest = facts.published.at(-1);
        const samples = replies.length || !latest ? replies : [await read(latest)];
        target = samples.sort((a, b) => b.at - a.at).map(reply => proseLanguage(reply.text)).find(Boolean);
      }
      if (!ownsAttempt()) return;
      const prompt = summaryPrompt(target ?? language, facts, changes, choices, replies, saved?.summary ?? '');
      for (let attempt = 0; attempt < 2; attempt++) {
        const result = await generate({
          directory, selection: 'configured-only', signal, timeoutMs: 45_000, onOverflow: 'error', maxOutputTokens: 600,
          onConfiguredModel: key => { choice = key; },
          onRequest: () => { requested = true; },
          ...prompt,
        });
        if (!ownsAttempt()) return;
        requested = true;
        const text = result.text;
        const leak = summaryLeak(text);
        if (leak) {
          prompt.prompt += `\nYour previous answer contained ${leak}; leave it out.`;
          continue;
        }
        if (!text.trim()) break;
        db().run('UPDATE lead_summaries SET summary=?,through=?,basis=?,generated=?,error=NULL WHERE owner=? AND attempted=?',
          [text, through, changes.basis, attempted, owner, attempted]);
        await saveRecap?.(owner, directory, signal).catch(() => console.warn('[session-lead] Could not save the team summary to the session'));
        return;
      }
      if (changes.repair) db().run('UPDATE lead_summaries SET basis=? WHERE owner=? AND attempted=?',
        [`rejected:${changes.basis}`, owner, attempted]);
    } catch (cause) {
      if (getTrustRefusal(cause)) failure = 'trust';
      else if (cause instanceof ConfiguredSmallModelError) {
        failure = 'unavailable';
        reason = cause.reason;
      }
    }
    if (ownsAttempt()) db().transaction(() => {
      db().run('UPDATE lead_summaries SET error=? WHERE owner=? AND attempted=?', [failure, owner, attempted]);
      if (db().get('SELECT changes() AS updated')?.updated !== 1) return;
      db().run('INSERT OR REPLACE INTO lead_summary_failures(owner,attempted,reason,choice,retry) VALUES(?,?,?,?,?)',
        [owner, attempted, reason, choice, attempted + (requested ? COOLDOWN : DISCOVERY_RETRY)]);
    });
  };
  const ensureSummary = async (owner: string, directory: string, facts: SummaryFacts, language: Language = DEFAULT_LANGUAGE) => {
    let flight = flights.get(owner);
    if (!flight) {
      const controller = new AbortController();
      const done = summarize(owner, directory, controller.signal, facts, language).finally(() => {
        if (flights.get(owner)?.controller === controller) flights.delete(owner);
      });
      flight = { controller, done };
      flights.set(owner, flight);
    }
    await flight.done;
    if (flight.controller.signal.aborted) throw new Error('Lead overview refresh cancelled');
  };
  const refreshOverview = async (owner: string, directory: string, facts: SummaryFacts, language: Language = DEFAULT_LANGUAGE) => {
    await ensureSummary(owner, directory, facts, language);
    return overview(owner, undefined, facts, language);
  };
  const cancel = (owner: string) => {
    flights.get(owner)?.controller.abort();
    flights.delete(owner);
  };
  return { overview, ensureSummary, refreshOverview, recordReport, syncPools, poolInput, inputs, cancel, stop: () => { recent.clear(); for (const owner of flights.keys()) cancel(owner); } };
}
