import express from 'express';
import { z } from 'zod';

import type { Application, Request, Response } from '../shared/http-contracts.js';
import { KeysActionError, type AccountKeysRuntime } from '@openchamber/account-core';

const BASE = '/api/openchamber-account';
const idSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const checkSchema = z.object({ check: z.string().min(1).max(16) });
const enrolSchema = z.object({ code: z.string().max(32).optional() });
const codeSchema = z.object({ code: z.string().min(1).max(32) });
const matchSchema = z.object({ code: z.string().regex(/^\d{6}$/) });
const kitSchema = z.object({ kit: z.string().min(1).max(128) });

const fail = (res: Response<unknown>, error: Error) => {
  if (error instanceof KeysActionError) return res.status(error.status).json({ error: error.message, code: error.code });
  console.warn('[account-keys] request failed:', error.message);
  return res.status(500).json({ error: 'The account keys request failed', code: 'failed' });
};

const param = (req: Request, name: string) => {
  const parsed = idSchema.safeParse(req.params[name]);
  return parsed.success ? parsed.data : null;
};

export const registerAccountKeysRoutes = (app: Application, runtime: AccountKeysRuntime) => {
  const json = express.json({ limit: '4kb' });
  const handle = <Answer>(route: string, method: 'get' | 'post' | 'delete', run: (req: Request, accountId: string) => Promise<Answer> | Answer) => {
    const handler = async (req: Request, res: Response<unknown>) => {
      res.setHeader('Cache-Control', 'no-store');
      const accountId = param(req, 'accountId');
      if (!accountId) return res.status(400).json({ error: 'Unknown account', code: 'unknown_account' });
      try {
        const result = await run(req, accountId);
        return res.json(result ?? { accounts: runtime.status() });
      } catch (error) {
        return fail(res, error instanceof Error ? error : new Error(String(error)));
      }
    };
    if (method === 'get') app.get(`${BASE}/accounts/:accountId/keys${route}`, handler);
    else if (method === 'post') app.post(`${BASE}/accounts/:accountId/keys${route}`, json, handler);
    else app.delete(`${BASE}/accounts/:accountId/keys${route}`, handler);
  };

  app.get(`${BASE}/keys`, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ accounts: runtime.status() });
  });
  app.post(`${BASE}/keys/refresh`, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ accounts: await runtime.refresh() });
  });

  handle('/setup', 'post', (_req, accountId) => runtime.beginSetup(accountId));
  handle('/new-kit', 'post', (_req, accountId) => runtime.beginNewKit(accountId));
  handle('/draft', 'get', (_req, accountId) => runtime.draft(accountId) ?? Promise.reject(new KeysActionError('no-draft', 404, 'No recovery kit is waiting')));
  handle('/draft', 'delete', (_req, accountId) => { runtime.discardDraft(accountId); });
  handle('/draft/confirm', 'post', async (req, accountId) => {
    const parsed = checkSchema.safeParse(req.body);
    if (!parsed.success) throw new KeysActionError('wrong-check', 400, 'Type the last four characters of the kit');
    await runtime.confirmDraft(accountId, parsed.data.check);
  });
  handle('/enrol', 'post', (req, accountId) => {
    const parsed = enrolSchema.safeParse(req.body ?? {});
    if (!parsed.success) throw new KeysActionError('bad-code', 400, 'The code is 12 letters and digits');
    return runtime.startEnrolment(accountId, parsed.data.code);
  });
  handle('/invitation', 'post', async (_req, accountId) => { await runtime.openInvitation(accountId); });
  handle('/enrol/match-seen', 'post', async (_req, accountId) => { await runtime.confirmMatchHere(accountId); });
  handle('/invitation', 'delete', async (_req, accountId) => { await runtime.closeInvitation(accountId); });
  handle('/enrol', 'delete', async (_req, accountId) => { await runtime.cancelEnrolment(accountId); });
  handle('/restore', 'post', async (req, accountId) => {
    const parsed = kitSchema.safeParse(req.body);
    if (!parsed.success) throw new KeysActionError('bad-kit', 400, 'Paste the recovery kit code');
    await runtime.restore(accountId, parsed.data.kit);
  });
  handle('/rejoin', 'post', async (_req, accountId) => { await runtime.rejoin(accountId); });

  app.post(`${BASE}/accounts/:accountId/keys/enrolments/:enrolmentId/approve`, json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const accountId = param(req, 'accountId');
    const enrolmentId = param(req, 'enrolmentId');
    const parsed = codeSchema.safeParse(req.body);
    if (!accountId || !enrolmentId || !parsed.success) return res.status(400).json({ error: 'Type the code shown on the new device', code: 'bad-code' });
    try {
      return res.json(await runtime.approveEnrolment(accountId, enrolmentId, parsed.data.code));
    } catch (error) {
      return fail(res, error instanceof Error ? error : new Error(String(error)));
    }
  });
  app.post(`${BASE}/accounts/:accountId/keys/enrolments/:enrolmentId/check`, json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const accountId = param(req, 'accountId');
    const enrolmentId = param(req, 'enrolmentId');
    const parsed = codeSchema.safeParse(req.body);
    if (!accountId || !enrolmentId || !parsed.success) return res.status(400).json({ error: 'Type the code shown on the new device', code: 'bad-code' });
    try {
      return res.json(await runtime.checkEnrolmentCode(accountId, enrolmentId, parsed.data.code));
    } catch (error) {
      return fail(res, error instanceof Error ? error : new Error(String(error)));
    }
  });
  app.post(`${BASE}/accounts/:accountId/keys/enrolments/:enrolmentId/match`, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const accountId = param(req, 'accountId');
    const enrolmentId = param(req, 'enrolmentId');
    if (!accountId || !enrolmentId) return res.status(400).json({ error: 'Unknown request', code: 'bad-request' });
    try {
      await runtime.startMatch(accountId, enrolmentId);
      return res.json({ accounts: runtime.status() });
    } catch (error) {
      return fail(res, error instanceof Error ? error : new Error(String(error)));
    }
  });
  app.post(`${BASE}/accounts/:accountId/keys/enrolments/:enrolmentId/match/confirm`, json, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const accountId = param(req, 'accountId');
    const enrolmentId = param(req, 'enrolmentId');
    const parsed = matchSchema.safeParse(req.body);
    if (!accountId || !enrolmentId || !parsed.success) return res.status(400).json({ error: 'Pick the code shown on the new device', code: 'bad-code' });
    try {
      return res.json(await runtime.confirmMatch(accountId, enrolmentId, parsed.data.code));
    } catch (error) {
      return fail(res, error instanceof Error ? error : new Error(String(error)));
    }
  });
  app.post(`${BASE}/accounts/:accountId/keys/enrolments/:enrolmentId/deny`, async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const accountId = param(req, 'accountId');
    const enrolmentId = param(req, 'enrolmentId');
    if (!accountId || !enrolmentId) return res.status(400).json({ error: 'Unknown request', code: 'bad-request' });
    try {
      await runtime.denyEnrolment(accountId, enrolmentId);
      return res.json({ accounts: runtime.status() });
    } catch (error) {
      return fail(res, error instanceof Error ? error : new Error(String(error)));
    }
  });
};
