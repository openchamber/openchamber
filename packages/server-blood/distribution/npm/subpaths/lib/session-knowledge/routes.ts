import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { hasProperties, isRecord } from '../shared/guards.js';
import type { Request } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/session-knowledge/routes.js';
export type * from '../../../contracts/lib/session-knowledge/routes.js';

const body = express.json({ limit: '1mb' });
const fields = binding<(value: z.output<typeof requestBody> | Request['query']) => {
  sessionId: string; directory: string; responseStyleInstruction?: string | null; id: string;
  pin?: { kind: 'note' | 'plan'; pinned: boolean };
}>('sessionRuntime.route');
const requestBody = z.record(z.string(), z.json()).catch({});
const copySchema = z.object({ body: z.string(), title: z.string() }).optional();
const agentSchema = z.object({ agent: z.string().min(1) });
function directoryHeader(value = '') {
  try { return decodeURIComponent(value); } catch { return value; }
}
export const registerSessionKnowledgeRoutes: typeof API.registerSessionKnowledgeRoutes = (app, { sessionKnowledgeRuntime: runtime }) => {
  app.post('/api/session-knowledge/sync', body, async (req, res) => {
    const { sessionId, directory, responseStyleInstruction } = fields(requestBody.parse(req.body));
    if (!sessionId || !directory) return res.status(400).json({ error: 'sessionId and directory are required' });
    return res.json({ synced: await runtime.sync(sessionId, directory, responseStyleInstruction) });
  });
  app.post('/api/session/:sessionId/agent', body, async (req, _res, next) => {
    const directory = directoryHeader(req.get('x-opencode-directory'));
    const agent = agentSchema.safeParse(req.body).data;
    const id = req.params.sessionId;
    if (id && directory && agent) await runtime.sync(id, directory, undefined, agent.agent);
    next();
  });
  app.get('/api/session-knowledge/summary', async (req, res) => {
    const { sessionId, directory } = fields(req.query);
    if (!directory) return res.json({ notes: [], plans: [], memory: { global: 0, project: 0 } });
    try {
      return res.json(sessionId ? await runtime.collectSummaryForSession(sessionId, directory) : await runtime.collectSummary(directory));
    } catch { return res.status(500).json({ error: 'Unable to read session knowledge' }); }
  });
  app.post('/api/session-knowledge/pin', body, async (req, res) => {
    if (!isRecord(req.body)) return res.status(400).json({ error: 'Body must be an object' });
    const { sessionId, directory, pin, id } = fields(requestBody.parse(req.body));
    if (!sessionId || !directory || !pin || !id) return res.status(400).json({ error: 'sessionId, directory, kind, id and pinned are required' });
    try {
      const copy = copySchema.safeParse(req.body.copy);
      if (!copy.success) return res.status(400).json({ error: 'Invalid pin copy' });
      return res.json({ pins: await runtime.setPin(sessionId, directory, pin.kind, id, pin.pinned, copy.data) });
    } catch (error) {
      return res.status(500).json({ error: (hasProperties(error) ? error.message : undefined) ?? 'Unable to update pin' });
    }
  });
};
