import express from 'express';
import { z } from 'zod';
import { asControlError } from '../openchamber-control/error.js';
import type { Request, Response } from '../shared/http-contracts.js';
import { MAX_WEBHOOK_BODY } from './webhooks/runtime.js';
import type * as API from '../../../contracts/lib/workflows/routes.js';

const ROOT = '/api/openchamber/workflows';
const text = z.string().trim().min(1);
const listQuery = z.union([z.object({ sessionId: text }), z.object({ directory: z.union([text, z.array(text).min(1).max(100)]) })]);
const directoryQuery = z.object({ directory: text });
const detailQuery = z.object({ scriptDirectory: text.optional() });
const rerunBody = detailQuery.extend({ args: z.json().optional() });
const answerBody = z.object({ key: text.max(200), choice: z.string().nullish(), note: z.string().optional() });
const hookBody = z.object({ directory: text, name: text });
const triggersBody = hookBody.extend({ enabled: z.boolean(), fingerprint: z.string().min(1).optional() });
const secretBody = hookBody.extend({ secret: z.string().trim().min(8).max(500) });
const startBody = hookBody.extend({ scriptDirectory: text.optional(), sessionId: text.nullish(), args: z.json().optional() });
const action = z.enum(['approve', 'decline', 'stop', 'resume']);

async function answer(res: Response, failure: string, run: () => Promise<object>) {
  try {
    return res.json(await run());
  } catch (error) {
    const { statusCode, message } = asControlError(error, failure);
    return res.status(statusCode).json({ error: message });
  }
}
function read<T>(res: Response, { success, data }: z.ZodSafeParseResult<T>, error: string) {
  if (!success) res.status(400).json({ error });
  return success ? { data } : null;
}

const readRawBody = (req: Request, limit: number) => new Promise<Buffer | null>((resolve, reject) => {
  const refuse = () => {
    req.removeAllListeners('data');
    req.resume();
    resolve(null);
  };
  const declared = Number(req.headers['content-length']);
  if (Number.isFinite(declared) && declared > limit) return refuse();
  const chunks: Buffer[] = [];
  let size = 0;
  req.on('data', (chunk: Buffer) => {
    size += chunk.length;
    if (size > limit) refuse();
    else chunks.push(chunk);
  });
  req.on('end', () => resolve(size > limit ? null : Buffer.concat(chunks)));
  req.on('error', reject);
});
const headersOf = (req: Request) => Object.fromEntries(Object.entries(req.headers).flatMap(([name, value]) =>
  value === undefined ? [] : [[name.toLowerCase(), Array.isArray(value) ? value.join(', ') : value]]));

export const registerWorkflowRoutes: typeof API.registerWorkflowRoutes = (app, runtime) => {
  const json = (limit: string) => express.json({ limit });

  app.get(ROOT, async (req, res) => {
    const query = read(res, listQuery.safeParse(req.query), 'sessionId or directory is required');
    return !query ? res : answer(res, 'Could not read workflow runs', async () => ({
      runs: 'sessionId' in query.data ? await runtime.list(query.data) : await runtime.listByDirectory({ directories: [query.data.directory].flat() }),
    }));
  });
  app.get(`${ROOT}/saved`, async (req, res) => {
    const query = read(res, directoryQuery.safeParse(req.query), 'directory is required');
    return !query ? res : answer(res, 'Could not read saved workflows', async () => {
      const { directory } = query.data;
      const [{ workflows }, triggers, webhooks] = await Promise.all([
        runtime.listSaved({ directory }), runtime.triggers.describe(directory), runtime.webhooks.describe(directory),
      ]);
      const byName = new Map(triggers.map(entry => [entry.name, entry]));
      return { workflows: workflows.map(item => ({ ...item, ...byName.get(item.name), webhook: webhooks.get(item.name) ?? null })) };
    });
  });
  app.post(`${ROOT}/saved/triggers`, json('4kb'), async (req, res) => {
    const body = read(res, triggersBody.safeParse(req.body), 'directory, name and enabled are required');
    return !body ? res : answer(res, 'Could not change the workflow triggers', async () => {
      const result = await runtime.triggers.setEnabled(body.data);
      await runtime.webhooks.onApprovalChanged(body.data.directory, body.data.name);
      return result;
    });
  });
  app.post(`${ROOT}/saved/webhook/rotate`, json('4kb'), async (req, res) => {
    const body = read(res, hookBody.safeParse(req.body), 'directory and name are required');
    return !body ? res : answer(res, 'Could not replace the webhook address', () => runtime.webhooks.rotate(body.data));
  });
  app.post(`${ROOT}/saved/webhook/secret`, json('4kb'), async (req, res) => {
    const body = read(res, secretBody.safeParse(req.body), 'directory, name and a secret of 8 to 500 characters are required');
    return !body ? res : answer(res, 'Could not save the webhook secret', () => runtime.webhooks.setSecret(body.data));
  });
  app.post(`${ROOT}/saved/webhook/github`, json('4kb'), async (req, res) => {
    const body = read(res, hookBody.safeParse(req.body), 'directory and name are required');
    return !body ? res : answer(res, 'Could not register the webhook on GitHub', () => runtime.webhooks.registerOnGitHub(body.data));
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
  app.post(`${ROOT}/start`, json('64kb'), async (req, res) => {
    const body = read(res, startBody.safeParse(req.body), 'directory and name are required');
    return !body ? res : answer(res, 'Could not start the workflow', () => runtime.startSaved(body.data));
  });
  app.get<unknown, { runId: string }>(`${ROOT}/:runId`, async (req, res) => {
    const query = read(res, detailQuery.safeParse(req.query), 'scriptDirectory, when given, is a folder');
    return !query ? res : answer(res, 'Could not read the workflow run', () => runtime.detail({ runId: req.params.runId, ...query.data }));
  });
  app.get<unknown, { runId: string; key: string }>(`${ROOT}/:runId/agents/:key`, async (req, res) =>
    answer(res, 'Could not read the workflow agent', () => runtime.agentDetail(req.params)));
  app.delete<unknown, { runId: string }>(`${ROOT}/:runId`, async (req, res) =>
    answer(res, 'Could not delete the workflow run', () => runtime.remove(req.params)));
  app.post<unknown, { runId: string }>(`${ROOT}/:runId/answer`, json('32kb'), async (req, res) => {
    const body = read(res, answerBody.safeParse(req.body), 'key is required, with a choice or a note');
    return !body ? res : answer(res, 'Could not answer the question', () => runtime.answer({ runId: req.params.runId, ...body.data }));
  });
  app.post<unknown, { runId: string }>(`${ROOT}/:runId/rerun`, json('64kb'), async (req, res) => {
    const body = read(res, rerunBody.safeParse(req.body ?? {}), 'scriptDirectory is a folder and args is JSON');
    return !body ? res : answer(res, 'Could not run the workflow again', () => runtime.rerun({ runId: req.params.runId, ...body.data }));
  });
  app.post<unknown, { runId: string; action: string }>(`${ROOT}/:runId/:action`, json('4kb'), async (req, res) => {
    const { runId, action: name } = req.params;
    const known = action.safeParse(name);
    if (!known.success) return res.status(404).json({ error: `Unknown workflow action: ${name}` });
    return answer(res, `Could not ${name} the workflow`, () => runtime[known.data]({ runId }));
  });
};
