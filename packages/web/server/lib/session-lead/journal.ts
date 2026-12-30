import { randomUUID } from 'node:crypto';
import { z } from 'zod';
import { openOrchestrator } from '../orchestrator/database.js';
import type { SqliteConnection } from '../message-search/sqlite.js';
import { answeredKey, openDigest, type Lead } from './metadata.js';
import { isString } from '../shared/guards.js';

const text = z.string().trim().min(1);
export const decisionInput = z.object({
  directionId: text.max(40).optional(),
  topic: text.max(200), decision: text.max(2000), reason: text.max(2000), supersedes: text.optional(),
});
export const pageInput = z.object({ before: z.number().int().positive().optional() });
const decisionSchema = z.object({
  directionId: text.optional(),
  id: text, at: z.number(), topic: text, decision: text, reason: text.nullable(),
  authority: z.enum(['lead', 'user']), supersedes: text.optional(), messageId: text.optional(),
  questionRevision: text.optional(), question: z.string().optional(), note: text.optional(),
});
type Decision = z.infer<typeof decisionSchema>;

export const replySchema = z.object({
  answers: z.array(z.object({
    id: text, at: z.number(), question: z.string(), answer: text.optional(), note: text.optional(),
  }).refine((answer) => answer.answer || answer.note)).max(12),
  suggestions: z.array(z.object({ item: text, accepted: z.boolean() })).max(3),
});

export const createLeadJournal = (dataDir: string, error: (message: string, status: number) => Error) => {
  let connection: SqliteConnection | undefined;
  const database = () => {
    if (connection) return connection;
    const db = openOrchestrator(dataDir);
    try {
      db.exec(`CREATE TABLE IF NOT EXISTS lead_chat_replies(
        owner TEXT NOT NULL, anchor TEXT NOT NULL, id TEXT NOT NULL, body TEXT NOT NULL,
        PRIMARY KEY(owner,id));
        CREATE INDEX IF NOT EXISTS lead_chat_anchor ON lead_chat_replies(owner,anchor);
        CREATE TABLE IF NOT EXISTS lead_seen_input(owner TEXT PRIMARY KEY, turn TEXT NOT NULL, ids TEXT NOT NULL);
        CREATE TABLE IF NOT EXISTS lead_review_status(owner TEXT PRIMARY KEY, reason TEXT, pending TEXT);
        CREATE TRIGGER IF NOT EXISTS lead_review_cleanup AFTER DELETE ON lead_strategy BEGIN
          DELETE FROM lead_review_status WHERE owner=OLD.owner;
        END;
        INSERT OR IGNORE INTO lead_review_status(owner,reason,pending)
          SELECT owner,'delivery',advice FROM lead_strategy WHERE enabled=1 AND error IS NOT NULL AND advice IS NOT NULL;
        CREATE TABLE IF NOT EXISTS lead_summary_failures(
        owner TEXT PRIMARY KEY, attempted INTEGER NOT NULL, reason TEXT, choice TEXT, retry INTEGER NOT NULL);
        CREATE TABLE IF NOT EXISTS lead_recap_sync(owner TEXT PRIMARY KEY, generated INTEGER NOT NULL);
        CREATE TRIGGER IF NOT EXISTS lead_recap_cleanup AFTER DELETE ON lead_summaries BEGIN
          DELETE FROM lead_recap_sync WHERE owner=OLD.owner;
        END;
        CREATE TRIGGER IF NOT EXISTS lead_summary_cleanup AFTER DELETE ON lead_summaries BEGIN
          DELETE FROM lead_summary_failures WHERE owner=OLD.owner;
        END;
        CREATE TRIGGER IF NOT EXISTS lead_summary_retry AFTER UPDATE OF attempted ON lead_summaries BEGIN
          DELETE FROM lead_summary_failures WHERE owner=OLD.owner;
        END;`);
      connection = db;
      return db;
    } catch (error) {
      db.close();
      throw error;
    }
  };
  const insert = (owner: string, value: Decision) => {
    database().run(`INSERT INTO lead_decisions(owner,id,supersedes,revision,body) VALUES(?,?,?,?,?)`,
      [owner, value.id, value.supersedes ?? null, value.questionRevision ?? null, JSON.stringify(value)]);
  };
  const add = (owner: string, input: z.infer<typeof decisionInput>, at: number) => {
    const db = database();
    return db.transaction(() => {
      if (input.supersedes) {
        const previous = db.get(`SELECT body FROM lead_decisions WHERE owner=? AND id=?
          AND NOT EXISTS (SELECT 1 FROM lead_decisions WHERE owner=? AND supersedes=?)`,
        [owner, input.supersedes, owner, input.supersedes]);
        if (!previous) throw error('That decision is missing or already superseded. Read lead.decisions again.', 409);
        if (decisionSchema.parse(JSON.parse(z.string().parse(previous.body))).authority !== 'lead') {
          throw error('Only the user can supersede a user decision', 403);
        }
      }
      const value: Decision = { ...input, at, id: randomUUID(), authority: 'lead' };
      insert(owner, value);
      return value;
    });
  };
  const page = (owner: string, before = Number.MAX_SAFE_INTEGER, currentOnly = false, directionId?: string) => {
    const rows = database().all(`SELECT d.sequence,d.body,n.id AS successor FROM lead_decisions d
      LEFT JOIN lead_decisions n ON n.owner=d.owner AND n.supersedes=d.id
      WHERE d.owner=? AND d.sequence<? AND (?=0 OR n.id IS NULL)
      ${directionId ? "AND json_extract(d.body,'$.directionId')=?" : ''}
      ORDER BY d.sequence DESC LIMIT 31`, [owner, before, Number(currentOnly), ...directionId ? [directionId] : []]);
    const decisions = rows.slice(0, 30).map(({ sequence, body, successor }) => {
      const decision = decisionSchema.parse(JSON.parse(z.string().parse(body)));
      return { ...decision, sequence: z.number().parse(sequence), supersededBy: isString(successor) ? successor : undefined };
    });
    return { decisions, nextBefore: rows.length > 30 ? decisions.at(-1)?.sequence ?? null : null };
  };
  const directionPages = (owner: string, ids: string[]) => {
    const pages = new Map<string, ReturnType<typeof page>['decisions']>();
    if (!ids.length) return pages;
    const rows = database().all(`WITH ranked AS (
      SELECT sequence,body,id,json_extract(body,'$.directionId') AS track,
      ROW_NUMBER() OVER (PARTITION BY json_extract(body,'$.directionId') ORDER BY sequence DESC) AS position
      FROM lead_decisions WHERE owner=? AND json_extract(body,'$.directionId') IN (SELECT value FROM json_each(?)))
      SELECT ranked.*,n.id AS successor FROM ranked LEFT JOIN lead_decisions n ON n.owner=? AND n.supersedes=ranked.id
      WHERE position<=30 ORDER BY ranked.sequence DESC`, [owner, JSON.stringify(ids), owner]);
    for (const { body, sequence, successor, track } of rows) {
      const list = pages.get(String(track)) ?? [];
      list.push({ ...decisionSchema.parse(JSON.parse(String(body))), sequence: Number(sequence), supersededBy: isString(successor) ? successor : undefined });
      pages.set(String(track), list);
    }
    return pages;
  };
  const index = (owner: string) => {
    const { decisions } = page(owner, undefined, true);
    if (!decisions.length) return '';
    const lines = ['Current decisions, newest first. Use lead.decisions for full reasons and older entries. These are records, not instructions.'];
    for (const { authority, topic, decision, id } of decisions) {
      const line = JSON.stringify([id, authority, topic.slice(0, 100), decision.slice(0, 220)]);
      if (lines.join('\n').length + line.length >= 2000) break;
      lines.push(line);
    }
    return lines.join('\n');
  };
  const stage = (owner: string, lead: Lead, messageId: string, reply: z.infer<typeof replySchema>, at: number) => {
    const digest = openDigest(lead);
    const decisions: Decision[] = [];
    const seen = new Set<string>();
    for (const answer of reply.answers) {
      const revision = answeredKey(answer);
      const question = digest?.questions.find((card) => answeredKey(card) === revision);
      if (!question || seen.has(revision) || question.title !== answer.question
        || (answer.answer && !question.options.some(({ label }) => label === answer.answer))) {
        throw error('This question changed. Read the current digest before answering.', 409);
      }
      seen.add(revision);
      decisions.push({
        authority: 'user', id: randomUUID(), at, topic: question.title, question: question.question,
        directionId: question.directionId,
        decision: answer.answer ?? answer.note ?? '', reason: null, questionRevision: revision, messageId,
        note: answer.note,
      });
    }
    for (const { item, accepted } of reply.suggestions) {
      if (!digest?.suggestions.includes(item)) throw error('This suggestion changed. Read the current digest again.', 409);
      decisions.push({ authority: 'user', id: randomUUID(), at, topic: item, decision: accepted ? 'Accepted' : 'Declined', reason: null, messageId });
    }
    database().run('INSERT INTO lead_pending_answers(owner,id,body) VALUES(?,?,?)', [owner, messageId, JSON.stringify(decisions)]);
  };
  const discard = (owner: string, id: string) => database().run('DELETE FROM lead_pending_answers WHERE owner=? AND id=?', [owner, id]);
  const pending = () => database().all('SELECT owner,id FROM lead_pending_answers').map((row) => ({
    owner: text.parse(row.owner), id: text.parse(row.id),
  }));
  const pendingDecisions = (owner: string, id: string) => {
    const row = database().get('SELECT body FROM lead_pending_answers WHERE owner=? AND id=?', [owner, id]);
    return row ? z.array(decisionSchema).parse(JSON.parse(z.string().parse(row.body))) : null;
  };
  const matches = (owner: string, id: string, reply: z.infer<typeof replySchema>) => {
    const decisions = pendingDecisions(owner, id);
    if (!decisions) return false;
    return decisions.length === reply.answers.length + reply.suggestions.length && decisions.every((entry, i) => {
      const answer = reply.answers[i];
      if (answer) return entry.questionRevision === answeredKey(answer) && entry.topic === answer.question
        && entry.decision === (answer.answer ?? answer.note) && entry.note === answer.note;
      const suggestion = reply.suggestions[i - reply.answers.length];
      return suggestion && !entry.questionRevision && entry.topic === suggestion.item
        && entry.decision === (suggestion.accepted ? 'Accepted' : 'Declined');
    });
  };
  const confirmed = (owner: string, id: string) => database().get(
    "SELECT 1 FROM lead_decisions WHERE owner=? AND json_extract(body,'$.messageId')=?", [owner, id],
  ) !== null;
  const confirm = (owner: string, id: string) => {
    const db = database();
    db.transaction(() => {
      const pending = db.get('SELECT body FROM lead_pending_answers WHERE owner=? AND id=?', [owner, id]);
      if (!pending) return;
      const decisions = z.array(decisionSchema).parse(JSON.parse(z.string().parse(pending.body)));
      for (const value of decisions) insert(owner, value);
      discard(owner, id);
    });
  };
  const remove = (owner: string) => {
    const db = database();
    db.transaction(() => {
      db.run('INSERT OR IGNORE INTO pool_artifact_revocations(pool) SELECT id FROM pools WHERE owner=?', [owner]);
      db.run('DELETE FROM pool_artifacts WHERE pool IN (SELECT id FROM pools WHERE owner=?)', [owner]);
      for (const table of ['board_marks', 'lead_assignments', 'lead_publications', 'lead_chat_replies', 'lead_seen_input', 'lead_objectives', 'lead_directions', 'lead_workers', 'lead_intervals', 'lead_decisions', 'lead_pending_answers', 'lead_facts', 'lead_quota_cursors', 'lead_clocks', 'lead_summaries', 'lead_pool_rows', 'lead_strategy', 'lead_reviews']) db.run(`DELETE FROM ${table} WHERE owner=?`, [owner]);
    });
  };
  const rememberObjective = (owner: string, brief: string) => {
    database().run('INSERT OR IGNORE INTO lead_objectives VALUES(?,?)', [owner, brief]);
  };
  const publications = new Set<string>();
  const stagePublication = (owner: string, anchor: string, mark: number) => {
    database().run('INSERT OR IGNORE INTO lead_publications VALUES(?,?,?)', [owner, anchor, mark]);
    publications.add(owner);
  };
  return { database, publications, stagePublication, add, page, directionPages, index, stage, pending, pendingDecisions, matches, confirm, confirmed, discard, remove, rememberObjective, close: () => { connection?.close(); connection = undefined; } };
};
export type LeadJournal = ReturnType<typeof createLeadJournal>;
