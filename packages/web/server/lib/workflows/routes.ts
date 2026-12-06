import express from 'express';
import { z } from 'zod';

import { asControlError } from '../openchamber-control/error.js';
import type { Application, Request } from '../shared/http-contracts.js';
import type { WorkflowServices } from './services.js';
import { MAX_WEBHOOK_BODY } from './webhooks/runtime.js';

const ACTIONS = new Set(['approve', 'decline', 'stop', 'resume']);
type WorkflowAction = 'approve' | 'decline' | 'stop' | 'resume';
const isWorkflowAction = (action: string): action is WorkflowAction => ACTIONS.has(action);
const listQuerySchema = z.union([
  z.object({ sessionId: z.string().trim().min(1) }),
  z.object({ directory: z.union([z.string().trim().min(1), z.array(z.string().trim().min(1)).min(1).max(100)]) }),
]);
const directoryQuerySchema = z.object({ directory: z.string().trim().min(1) });
const detailQuerySchema = z.object({ scriptDirectory: z.string().trim().min(1).optional() });
const rerunBodySchema = z.object({ scriptDirectory: z.string().trim().min(1).optional(), args: z.json().optional() });
const answerBodySchema = z.object({
  key: z.string().trim().min(1).max(200),
  choice: z.string().nullish(),
  note: z.string().optional(),
});
const triggersBodySchema = z.object({
  directory: z.string().trim().min(1),
  name: z.string().trim().min(1),
  enabled: z.boolean(),
  fingerprint: z.string().min(1).optional(),
});
const webhookBodySchema = z.object({ directory: z.string().trim().min(1), name: z.string().trim().min(1) });
const secretBodySchema = webhookBodySchema.extend({ secret: z.string().trim().min(8).max(500) });

const readRawBody = (req: Request, limit: number) => new Promise<Buffer | null>((resolve, reject) => {
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) {
    req.resume();
    resolve(null);
    return;
  }
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > limit) {
      req.removeAllListeners('data');
      req.resume();
      resolve(null);
      return;
    }
    chunks.push(chunk);
  });
  req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks)));
  req.on('error', reject);
});

const headersOf = (req: Request) => Object.fromEntries(Object.entries(req.headers).flatMap(([name, value]) => {
  if (value === undefined) return [];
  return [[name.toLowerCase(), Array.isArray(value) ? value.join(', ') : value]];
}));

const startBodySchema = z.object({
  directory: z.string().trim().min(1),
  scriptDirectory: z.string().trim().min(1).optional(),
  sessionId: z.string().trim().min(1).nullish(),
  name: z.string().trim().min(1),
  args: z.json().optional(),
});

export const registerWorkflowRoutes = (app: Application, runtime: WorkflowServices) => {
  app.get('/api/openchamber/workflows', async (req, res) => {
    const query = listQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: 'sessionId or directory is required' });
    try {
      const runs = 'sessionId' in query.data
        ? await runtime.list({ sessionId: query.data.sessionId })
        : await runtime.listByDirectory({ directories: [query.data.directory].flat() });
      return res.json({ runs });
    } catch (error) {
      const controlError = asControlError(error, 'Could not read workflow runs');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.get('/api/openchamber/workflows/saved', async (req, res) => {
    const query = directoryQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: 'directory is required' });
    try {
      const [{ workflows }, triggers, webhooks] = await Promise.all([
        runtime.listSaved({ directory: query.data.directory }),
        runtime.triggers.describe(query.data.directory),
        runtime.webhooks.describe(query.data.directory),
      ]);
      const byName = new Map(triggers.map((entry) => [entry.name, entry]));
      return res.json({ workflows: workflows.map((workflow) => ({ ...workflow, ...byName.get(workflow.name), webhook: webhooks.get(workflow.name) ?? null })) });
    } catch (error) {
      const controlError = asControlError(error, 'Could not read saved workflows');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post('/api/openchamber/workflows/saved/triggers', express.json({ limit: '4kb' }), async (req, res) => {
    const body = triggersBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'directory, name and enabled are required' });
    try {
      const result = await runtime.triggers.setEnabled(body.data);
      await runtime.webhooks.onApprovalChanged(body.data.directory, body.data.name);
      return res.json(result);
    } catch (error) {
      const controlError = asControlError(error, 'Could not change the workflow triggers');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post('/api/openchamber/workflows/saved/webhook/rotate', express.json({ limit: '4kb' }), async (req, res) => {
    const body = webhookBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'directory and name are required' });
    try {
      return res.json(await runtime.webhooks.rotate(body.data));
    } catch (error) {
      const controlError = asControlError(error, 'Could not replace the webhook address');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post('/api/openchamber/workflows/saved/webhook/secret', express.json({ limit: '4kb' }), async (req, res) => {
    const body = secretBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'directory, name and a secret of 8 to 500 characters are required' });
    try {
      return res.json(await runtime.webhooks.setSecret(body.data));
    } catch (error) {
      const controlError = asControlError(error, 'Could not save the webhook secret');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post('/api/openchamber/workflows/saved/webhook/github', express.json({ limit: '4kb' }), async (req, res) => {
    const body = webhookBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'directory and name are required' });
    try {
      return res.json(await runtime.webhooks.registerOnGitHub(body.data));
    } catch (error) {
      const controlError = asControlError(error, 'Could not register the webhook on GitHub');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post<unknown, { id: string }>('/api/hooks/:id', async (req, res) => {
    try {
      const body = await readRawBody(req, MAX_WEBHOOK_BODY);
      if (!body) return res.status(413).json({ ok: false, outcome: 'too-large', limit: MAX_WEBHOOK_BODY });
      const result = await runtime.webhooks.accept(req.params.id, { headers: headersOf(req), body, receivedAt: Date.now() }, 'direct');
      return res.status(result.status).json(result.body);
    } catch (error) {
      console.warn('[workflow-webhooks] a delivery failed:', error instanceof Error ? error.message : error);
      return res.status(500).json({ ok: false, outcome: 'failed' });
    }
  });

  app.post('/api/openchamber/workflows/start', express.json({ limit: '64kb' }), async (req, res) => {
    const body = startBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'directory and name are required' });
    try {
      return res.json(await runtime.startSaved(body.data));
    } catch (error) {
      const controlError = asControlError(error, 'Could not start the workflow');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.get<unknown, { runId: string }>('/api/openchamber/workflows/:runId', async (req, res) => {
    const query = detailQuerySchema.safeParse(req.query);
    if (!query.success) return res.status(400).json({ error: 'scriptDirectory, when given, is a folder' });
    try {
      return res.json(await runtime.detail({ runId: req.params.runId, scriptDirectory: query.data.scriptDirectory }));
    } catch (error) {
      const controlError = asControlError(error, 'Could not read the workflow run');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.get<unknown, { runId: string; key: string }>('/api/openchamber/workflows/:runId/agents/:key', async (req, res) => {
    try {
      return res.json(await runtime.agentDetail({ runId: req.params.runId, key: req.params.key }));
    } catch (error) {
      const controlError = asControlError(error, 'Could not read the workflow agent');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.delete<unknown, { runId: string }>('/api/openchamber/workflows/:runId', async (req, res) => {
    try {
      const input: Parameters<typeof runtime.remove>[0] = { runId: req.params.runId };
      if (req.query.force === 'true') input.force = true;
      return res.json(await runtime.remove(input));
    } catch (error) {
      const controlError = asControlError(error, 'Could not delete the workflow run');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post<unknown, { runId: string }>('/api/openchamber/workflows/:runId/answer', express.json({ limit: '32kb' }), async (req, res) => {
    const body = answerBodySchema.safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'key is required, with a choice or a note' });
    try {
      return res.json(await runtime.answer({ runId: req.params.runId, ...body.data }));
    } catch (error) {
      const controlError = asControlError(error, 'Could not answer the question');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post<unknown, { runId: string }>('/api/openchamber/workflows/:runId/rerun', express.json({ limit: '64kb' }), async (req, res) => {
    const body = rerunBodySchema.safeParse(req.body ?? {});
    if (!body.success) return res.status(400).json({ error: 'scriptDirectory is a folder and args is JSON' });
    try {
      return res.json(await runtime.rerun({ runId: req.params.runId, scriptDirectory: body.data.scriptDirectory, args: body.data.args }));
    } catch (error) {
      const controlError = asControlError(error, 'Could not run the workflow again');
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });

  app.post<unknown, { runId: string; action: string }>('/api/openchamber/workflows/:runId/:action', express.json({ limit: '4kb' }), async (req, res) => {
    const { runId, action } = req.params;
    if (!isWorkflowAction(action)) return res.status(404).json({ error: `Unknown workflow action: ${action}` });
    try {
      return res.json(await runtime[action]({ runId }));
    } catch (error) {
      const controlError = asControlError(error, `Could not ${action} the workflow`);
      return res.status(controlError.statusCode).json({ error: controlError.message });
    }
  });
};
