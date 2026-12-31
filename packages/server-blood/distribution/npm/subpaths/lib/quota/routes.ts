import express from 'express';
import { z } from 'zod';
import { binding } from '../../native.js';
import { isEnterpriseMode, ENTERPRISE_MODE_ERROR } from '../enterprise-mode.js';
import { isHubRequest } from '../upstreams/own-origin.js';
import type { Application, Request, Response } from '../shared/http-contracts.js';
import { normalizers, readManagedCredential, writeManagedCredential, deleteManagedCredential, getManagedCredentialStatus } from './credentials/providers.js';
import type { ManagedCredentialProvider as Id, CredentialJson } from './credentials/contracts.js';
import { importCursorCredential, validateCursorCredential } from './providers/cursor.js';
import { fetchExeDevUsage } from './providers/exe-dev.js';
import { fetchQuota as zenmux } from './providers/zenmux.js';
import { aliases, giftResetTypes, useZaiGiftReset } from './providers/zai.js';
import { claimClaudeLimitReset, listClaudeLimitResets } from './providers/claude/limit-reset-claim.js';
import { claimCodexLimitReset, listCodexLimitResets } from './providers/codex-limit-reset-claim.js';
import { listExtensionQuotaProviders } from './extension-registry.js';
import { QuotaRouteError } from './route-error.js';
import type { QuotaRoutesDependencies } from '../../../contracts/lib/quota/routes.js';

const query = z.object({ providers: z.string().max(1024).regex(/^[a-z0-9,-]+$/), refresh: z.literal('1').optional() });
const target = z.object({ kind: z.enum(['session', 'weekly', 'model', 'general']),
  model: z.string().min(1).max(200).optional(), account: z.string().min(1).max(128) });
const gift = z.object({ recordId: z.number(), resetType: z.string().refine(value => giftResetTypes.includes(value)),
  grantType: z.string().refine(value => Boolean(value.trim())).optional() });
const active = new Set<string>();
const managed = binding<(res: Response, id: string | undefined, parsers: typeof normalizers) => Id | null>('quota.managed');
const route = binding<{
  (res: Response, id: null, kind: 'credentials', hub: boolean): boolean | null;
  (res: Response, id: string | undefined, kind: 'gift' | 'list', blocked: boolean, message: string, ids: string[]): string | null;
  (res: Response, id: string, kind: 'use', blocked: boolean, message: string, ids: string[], req: Request,
    schema: typeof target, active: Set<string>): z.infer<typeof target> | null;
}>('quota.route');
const restricted = (req: Request) => isHubRequest(req) && isEnterpriseMode();
const bad = (res: Response, error: Error) => res.status(400).json({ code: 'INVALID_CREDENTIAL', error: error.message });
const failed = (res: Response, error: QuotaRouteError) => res.status(error.status).json({ code: error.code, error: error.message });
const json = z.json();
type Credential = NonNullable<ReturnType<typeof normalizers[Id]>>;
async function validate(value: Credential) {
  if ('accessToken' in value) return validateCursorCredential(value);
  if ('usageToken' in value) return fetchExeDevUsage(value);
  const result = await zenmux({ readCredential: () => value });
  if (!result.ok) throw new Error(result.error ?? 'Credential validation failed');
}
async function credential(req: Request, res: Response, action: 'save' | 'validate' | 'import') {
  const id = managed(res, req.params.providerId, normalizers);
  if (!id) return;
  try {
    if (action === 'import') {
      if (id !== 'cursor') return res.status(404).json({ code: 'IMPORT_UNAVAILABLE', error: 'Import unavailable' });
      return res.json(await importCursorCredential());
    }
    const body: CredentialJson | undefined = action === 'save' ? json.safeParse(req.body).data : undefined;
    const value = action === 'save' ? normalizers[id](body) : readManagedCredential(id);
    if (!value) return action === 'save' ? bad(res, new Error('Invalid credential')) :
      res.status(404).json({ code: 'NOT_CONFIGURED', error: 'Not configured' });
    await validate(value);
    return res.json(action === 'save' ? writeManagedCredential(id, value) : { valid: true });
  } catch (error) {
    return bad(res, error instanceof Error ? error : new Error('Credential validation failed'));
  }
}
export function registerQuotaRoutes(app: Application, { getQuotaProviders }: QuotaRoutesDependencies) {
  const parse = () => express.json({ limit: '16kb' });
  const path = '/api/quota/credentials/:providerId';
  app.use('/api/quota/credentials', (req, res, next) => {
    if (route(res, null, 'credentials', isHubRequest(req))) next();
  });
  for (const action of ['readable', 'usage']) {
    app.get(`/api/quota/accounts/${action}`, async (req, res) => {
      const parsed = query.safeParse(req.query);
      if (!parsed.success) return res.status(400).json({ code: 'INVALID_REQUEST' });
      res.set('Cache-Control', 'no-store');
      try {
        const api = await import('./accounts.js');
        const ids = parsed.data.providers.split(',');
        return res.json(action === 'usage' ? { accounts: await api.listAccountUsage(ids, parsed.data.refresh === '1') } :
          { readable: await api.countReadableAccounts(ids) });
      } catch { return res.status(503).json({ code: 'ACCOUNT_USAGE_UNAVAILABLE' }); }
    });
  }
  app.get('/api/quota/extensions', (_req, res) => { res.json({ extensions: listExtensionQuotaProviders() }); });
  app.get('/api/quota/providers', async (_req, res) => {
    try { res.json({ providers: await (await getQuotaProviders()).listConfiguredQuotaProviders() }); }
    catch (error) {
      console.error('Failed to list quota providers:', error);
      res.status(500).json({ error: (error instanceof Error && error.message) || 'Failed to list quota providers' });
    }
  });
  app.get(path, (req, res) => {
    const id = managed(res, req.params.providerId, normalizers);
    if (id) res.json(getManagedCredentialStatus(id));
  });
  app.put(path, parse(), (req, res) => credential(req, res, 'save'));
  app.post(`${path}/validate`, (req, res) => credential(req, res, 'validate'));
  app.post(`${path}/import`, (req, res) => credential(req, res, 'import'));
  app.delete(path, (req, res) => {
    const id = managed(res, req.params.providerId, normalizers);
    if (!id) return;
    deleteManagedCredential(id);
    res.json({ configured: false });
  });
  app.get('/api/quota/:providerId', async (req, res) => {
    const id = req.params.providerId;
    if (!id) return res.status(400).json({ error: 'Provider ID is required' });
    try { return res.json(await (await getQuotaProviders()).fetchQuotaForProvider(id)); }
    catch (error) {
      if (error instanceof QuotaRouteError) return failed(res, error);
      console.error('Failed to fetch quota:', error);
      return res.status(500).json({ error: (error instanceof Error && error.message) || 'Failed to fetch quota' });
    }
  });
  app.post('/api/quota/:providerId/gift-reset/use', parse(), async (req, res) => {
    if (!route(res, req.params.providerId, 'gift', restricted(req), ENTERPRISE_MODE_ERROR, aliases)) return;
    const body = gift.safeParse(req.body);
    if (!body.success) return res.status(400).json({ code: 'INVALID_REQUEST', error: 'Invalid gift reset request' });
    try {
      await useZaiGiftReset(body.data);
      return res.json({ success: true });
    } catch (error) {
      const message = error instanceof Error ? error.message : '';
      if (message === 'Not configured') return res.status(400).json({ code: 'NOT_CONFIGURED', error: message });
      console.error('Failed to activate gift reset:', error);
      return res.status(502).json({ error: message || 'Failed to activate gift reset' });
    }
  });
  app.get('/api/quota/:providerId/limit-resets', async (req, res) => {
    const id = route(res, req.params.providerId, 'list', restricted(req), ENTERPRISE_MODE_ERROR, aliases);
    if (!id) return;
    try { return res.json(await (id === 'claude' ? listClaudeLimitResets() : listCodexLimitResets())); }
    catch (error) {
      if (error instanceof QuotaRouteError) return failed(res, error);
      console.error('Failed to read limit resets:', error);
      return res.status(502).json({ code: 'RESETS_UNREADABLE', error: 'Failed to read the limit resets' });
    }
  });
  app.post('/api/quota/:providerId/limit-reset/use', parse(), async (req, res) => {
    const id = req.params.providerId;
    const body = route(res, id, 'use', restricted(req), ENTERPRISE_MODE_ERROR, aliases, req, target, active);
    if (!body) return;
    try {
      if (id === 'claude') await claimClaudeLimitReset(body);
      else await claimCodexLimitReset(body.account);
      return res.json({ success: true });
    } catch (error) {
      if (error instanceof QuotaRouteError) return failed(res, error);
      console.error('Failed to use a limit reset:', error);
      const timeout = error instanceof DOMException && error.name === 'TimeoutError';
      return res.status(502).json({ code: 'RESET_FAILED', error: timeout ?
        'The request timed out before the reset was asked for. No reset was used.' : 'Failed to use the limit reset' });
    } finally { active.delete(id); }
  });
}
