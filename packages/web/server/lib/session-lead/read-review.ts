import { z } from 'zod';
import type { LeadJournal } from './journal.js';
import { evidenceSchema } from './overview.js';
import { reviewResult } from './review-contract.js';

const source = z.object({
  id: z.string(), kind: z.enum(['board', 'question', 'reply', 'squad']), text: z.string().optional(),
});
const evidence = z.union([z.array(z.string()).transform(() => []), z.object({ sources: z.array(source) }).transform(row => row.sources)]);
const stored = z.object({ at: z.number(), model: z.string(), variant: z.string().nullable(), evidence: z.string(), body: z.string() });

export function readReview(journal: LeadJournal, owner: string) {
  const db = journal.database();
  const latest = db.get('SELECT * FROM lead_reviews WHERE owner=? ORDER BY at DESC,rowid DESC LIMIT 1', [owner]);
  if (!latest) return null;
  const { at, model, variant, evidence: raw, body } = stored.parse(latest);
  const sources = new Map(evidence.parse(JSON.parse(raw)).map(item => [item.id, item]));
  const resolve = (id: string) => {
    const snapshot = sources.get(id);
    if (snapshot) return { kind: snapshot.kind, text: snapshot.text };
    const key = id.replace(/^squad:(squad_)?/, prefix => prefix.replaceAll('squad', 'pool'));
    const fact = db.get('SELECT body FROM lead_facts WHERE owner=? AND id=?', [owner, key]);
    if (fact) {
      const item = evidenceSchema.parse(JSON.parse(String(fact.body)));
      return { kind: item.source === 'pool' ? 'squad' : item.source, text: item.text.slice(0, 320),
        title: item.title, sessionId: item.sessionId, nodeId: item.machineId };
    }
    const decision = db.get("SELECT json_extract(body,'$.decision') AS text FROM lead_decisions WHERE owner=? AND id=?", [owner, id]);
    if (decision) return { kind: 'decision', text: String(decision.text).slice(0, 320) };
    return { kind: 'missing' };
  };
  const { recommendations } = reviewResult.parse(JSON.parse(body));
  return { at, model, variant, recommendations: recommendations.map(({ action, reason, check, evidenceIds }) => ({
    action, reason, check, sources: [...new Set(evidenceIds)].map(resolve),
  })) };
}
