import express from 'express';
import { z } from 'zod';
import type { Application, RequestHandler } from '../shared/http-contracts.js';
import { KeysActionError, type AccountKeysRuntime, type JsonValue } from '@openchamber/account-core';

const base = '/api/openchamber-account';
const keys = `${base}/accounts/:accountId/keys`;
const id = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const check = z.object({ check: z.string().min(1).max(16) });
const enrol = z.object({ code: z.string().max(32).optional() });
const kit = z.object({ kit: z.string().min(1).max(128) });
const code = z.object({ code: z.string().min(1).max(32) });
const match = z.object({ code: z.string().regex(/^\d{6}$/) });

export const registerAccountKeysRoutes = (app: Application, runtime: Omit<AccountKeysRuntime, 'keyAccess'>) => {
  const json = express.json({ limit: '4kb' });
  const status = () => ({ accounts: runtime.status() });
  app.get(`${base}/keys`, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(status());
  });
  app.post(`${base}/keys/refresh`, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json({ accounts: await runtime.refresh() });
  });

  type KeysHandler = RequestHandler<JsonValue | undefined>;
  const action = (run: KeysHandler): KeysHandler => async (req, res, next) => {
    res.setHeader('Cache-Control', 'no-store');
    try {
      return await run(req, res, next);
    } catch (error) {
      if (error instanceof KeysActionError) return res.status(error.status).json({ error: error.message, code: error.code });
      console.warn('[account-keys] request failed:', error instanceof Error ? error.message : String(error));
      return res.status(500).json({ error: 'The account keys request failed', code: 'failed' });
    }
  };
  type AccountResult = void | Promise<void> | ReturnType<AccountKeysRuntime['beginSetup' | 'beginNewKit' | 'draft' | 'startEnrolment']>;
  const account = (run: (accountId: string, body: JsonValue | undefined) => AccountResult) => action(async (req, res) => {
    const accountId = id.safeParse(req.params.accountId);
    if (!accountId.success) return res.status(400).json({ error: 'Unknown account', code: 'unknown_account' });
    return res.json((await run(accountId.data, req.body)) ?? status());
  });

  app.post(`${keys}/setup`, json, account(a => runtime.beginSetup(a)));
  app.post(`${keys}/new-kit`, json, account(a => runtime.beginNewKit(a)));
  app.get(`${keys}/draft`, account(a => {
    const draft = runtime.draft(a);
    if (draft == null) throw new KeysActionError('no-draft', 404, 'No recovery kit is waiting');
    return draft;
  }));
  app.delete(`${keys}/draft`, account(a => { runtime.discardDraft(a); }));
  app.post(`${keys}/draft/confirm`, json, account(async (a, body) => {
    const parsed = check.safeParse(body);
    if (!parsed.success) throw new KeysActionError('wrong-check', 400, 'Type the last four characters of the kit');
    await runtime.confirmDraft(a, parsed.data.check);
  }));
  app.post(`${keys}/enrol`, json, account((a, body) => {
    const parsed = enrol.safeParse(body ?? {});
    if (!parsed.success) throw new KeysActionError('bad-code', 400, 'The code is 12 letters and digits');
    return runtime.startEnrolment(a, parsed.data.code);
  }));
  app.post(`${keys}/invitation`, json, account(async a => { await runtime.openInvitation(a); }));
  app.post(`${keys}/enrol/match-seen`, json, account(async a => { await runtime.confirmMatchHere(a); }));
  app.delete(`${keys}/invitation`, account(async a => { await runtime.closeInvitation(a); }));
  app.delete(`${keys}/enrol`, account(async a => { await runtime.cancelEnrolment(a); }));
  app.post(`${keys}/restore`, json, account(async (a, body) => {
    const parsed = kit.safeParse(body);
    if (!parsed.success) throw new KeysActionError('bad-kit', 400, 'Paste the recovery kit code');
    await runtime.restore(a, parsed.data.kit);
  }));
  app.post(`${keys}/rejoin`, json, account(async a => { await runtime.rejoin(a); }));

  const request = `${keys}/enrolments/:enrolmentId`;
  type CodeAction = AccountKeysRuntime['approveEnrolment' | 'checkEnrolmentCode' | 'confirmMatch'];
  const withCode = (schema: typeof code, run: CodeAction) =>
    action(async (req, res) => {
      const { accountId, enrolmentId } = req.params;
      const parsed = schema.safeParse(req.body);
      if (!id.safeParse(accountId).success || !id.safeParse(enrolmentId).success || !parsed.success) {
        const error = schema === match ? 'Pick the code shown on the new device' : 'Type the code shown on the new device';
        return res.status(400).json({ error, code: 'bad-code' });
      }
      return res.json(await run(accountId, enrolmentId, parsed.data.code));
    });
  type RequestAction = AccountKeysRuntime['startMatch' | 'denyEnrolment'];
  const withoutCode = (run: RequestAction) => action(async (req, res) => {
    const { accountId, enrolmentId } = req.params;
    if (!id.safeParse(accountId).success || !id.safeParse(enrolmentId).success) {
      return res.status(400).json({ error: 'Unknown request', code: 'bad-request' });
    }
    await run(accountId, enrolmentId);
    return res.json(status());
  });
  app.post(`${request}/approve`, json, withCode(code, (a, e, value) => runtime.approveEnrolment(a, e, value)));
  app.post(`${request}/check`, json, withCode(code, (a, e, value) => runtime.checkEnrolmentCode(a, e, value)));
  app.post(`${request}/match`, withoutCode((a, e) => runtime.startMatch(a, e)));
  app.post(`${request}/match/confirm`, json, withCode(match, (a, e, value) => runtime.confirmMatch(a, e, value)));
  app.post(`${request}/deny`, withoutCode((a, e) => runtime.denyEnrolment(a, e)));
};
