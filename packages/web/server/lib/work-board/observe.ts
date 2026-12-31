import { z } from 'zod';
import { REPORT_STATES } from '../dispatch-results/report.js';
import { parseNodeKey } from '../nodes/paths.js';
import type { ObservedTeam } from '../session-lead/team-status.js';

export const ownSessionsSchema = z.object({ sessions: z.array(z.object({
  id: z.string(), directory: z.string().nullish(), updated: z.number().optional(), status: z.object({ type: z.string() }).optional(),
  report: z.object({ state: z.enum(REPORT_STATES), summary: z.string(), at: z.number(), question: z.string().optional() }).optional(),
})) });

const UNSEEN = ['unknown', 'unreachable', 'refused'];

export const observedTeam = ({ sessions }: z.infer<typeof ownSessionsSchema>, now: number): ObservedTeam => {
  const live = new Map<string, number>();
  const held = new Set<string>();
  const known = new Set<string>();
  const reports = new Map<string, { state: string; at: number; text: string }>();
  for (const { id, directory, updated, status, report } of sessions) {
    const node = directory ? parseNodeKey(directory) : null;
    const key = node ? `${node.nodeId}:${id}` : id;
    const seen = status !== undefined && !UNSEEN.includes(status.type);
    if (seen) known.add(key);
    if (status?.type === 'waiting') held.add(key);
    if (status?.type === 'busy') live.set(key, now);
    const ended = node && !report && seen && updated !== undefined && status.type !== 'busy' && status.type !== 'waiting';
    if (ended) reports.set(key, { state: 'done', at: updated, text: `Its turn ended. Its report is kept on its machine: read session.messages with sessionId ${id}.` });
    if (report) reports.set(key, { state: report.state, at: report.at, text: report.question ? `${report.summary} Question: ${report.question}` : report.summary });
  }
  return { live, held, known, reports };
};
