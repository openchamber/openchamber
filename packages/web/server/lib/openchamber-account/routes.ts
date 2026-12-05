import express from 'express';
import { z } from 'zod';

import { connectReadiness, keepSignedRelayRoutes, type DeviceKeyAccess } from '@openchamber/account-core';

import type { Application, Request, Response } from '../shared/http-contracts.js';
import { AccountUnavailableError, type OpenChamberAccountRuntime } from './runtime.js';

const BASE = '/api/openchamber-account';

const signInBodySchema = z.object({ installId: z.string().trim().min(8).max(128).nullish() }).catch({ installId: null });
const accountIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const instanceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const deviceIdSchema = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);

const ENTERPRISE_ERROR = 'Enterprise mode turns OpenChamber accounts off on this server.';

const refusal = (res: Response<unknown>, error: Error, fallback: string) => {
  if (error instanceof AccountUnavailableError) {
    switch (error.reason) {
      case 'enterprise_mode':
        return res.status(403).json({ error: ENTERPRISE_ERROR, code: 'enterprise_mode' });
      case 'not_launched':
        return res.status(404).json({ error: 'OpenChamber accounts are not available in this build.', code: 'not_launched' });
      case 'not_enabled':
        return res.status(503).json({ error: 'The account service does not take sign-ins yet.', code: 'not_enabled' });
      case 'unreachable':
        return res.status(502).json({ error: 'The account service could not be reached.', code: 'unreachable' });
    }
  }
  console.warn('[openchamber-account]', fallback, error.message);
  return res.status(500).json({ error: fallback });
};

const accountIdOf = (req: Request) => {
  const parsed = accountIdSchema.safeParse(req.params.accountId);
  return parsed.success ? parsed.data : null;
};

export const connectAsThisDevice = async (
  runtime: Pick<OpenChamberAccountRuntime, 'connectGrant'>, keys: DeviceKeyAccess, accountId: string, target: { instanceId: string; machineDeviceId: string },
) => {
  const readiness = await connectReadiness(keys, accountId, target, Date.now);
  if (readiness.status !== 'ready') return { status: readiness.status };
  const granted = await runtime.connectGrant(accountId, target.instanceId);
  if (granted.status !== 'ok') return granted;
  const proof = await readiness.prove(granted.grant);
  return proof ? { ...granted, proof } : { status: 'needs_enrolment' as const };
};

export const registerOpenChamberAccountRoutes = (
  app: Application, runtime: OpenChamberAccountRuntime, keys: DeviceKeyAccess, mayRequestGrant: (req: Request, accountId: string) => boolean,
) => {
  app.get(`${BASE}/status`, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(runtime.status());
  });

  app.post(`${BASE}/refresh`, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(await runtime.refresh());
  });

  app.post(`${BASE}/sign-in`, express.json({ limit: '4kb' }), async (req, res) => {
    try {
      const { installId } = signInBodySchema.parse(req.body);
      return res.json(await runtime.startSignIn({ installId: installId ?? null }));
    } catch (error) {
      return refusal(res, error instanceof Error ? error : new Error(String(error)), 'Sign-in could not start');
    }
  });

  app.delete(`${BASE}/sign-in`, (_req, res) => {
    runtime.cancelSignIn();
    return res.json(runtime.status());
  });

  app.post(`${BASE}/accounts/:accountId/sign-out`, async (req, res) => {
    const accountId = accountIdOf(req);
    if (!accountId) return res.status(400).json({ error: 'Unknown account' });
    try {
      return res.json(await runtime.signOut(accountId));
    } catch (error) {
      return refusal(res, error instanceof Error ? error : new Error(String(error)), 'Sign-out failed');
    }
  });

  app.get(`${BASE}/accounts/:accountId/machines`, async (req, res) => {
    const accountId = accountIdOf(req);
    if (!accountId) return res.status(400).json({ error: 'Unknown account' });
    try {
      const machines = await runtime.machines(accountId);
      if (!machines) return res.status(404).json({ error: 'Not signed in to this account', code: 'not_signed_in' });
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ machines: await keepSignedRelayRoutes(await keys.members(accountId), machines) });
    } catch (error) {
      return refusal(res, error instanceof Error ? error : new Error(String(error)), 'Could not read the machines of this account');
    }
  });

  app.post(`${BASE}/accounts/:accountId/connect-grant`, express.json({ limit: '4kb' }), async (req, res) => {
    const accountId = accountIdOf(req);
    const body = z.object({ instanceId: instanceIdSchema, machineDeviceId: deviceIdSchema }).safeParse(req.body);
    if (!accountId || !body.success) return res.status(400).json({ error: 'Unknown account or machine' });
    if (!mayRequestGrant(req, accountId)) return res.status(403).json({ error: 'Sign in with this account to connect to its machines.', code: 'account_session_required' });
    try {
      res.setHeader('Cache-Control', 'no-store');
      return res.json(await connectAsThisDevice(runtime, keys, accountId, body.data));
    } catch (error) {
      return refusal(res, error instanceof Error ? error : new Error(String(error)), 'Could not ask for a connection');
    }
  });

  app.post(`${BASE}/wake`, express.json({ limit: '4kb' }), async (req, res) => {
    const body = z.object({ instanceId: instanceIdSchema }).safeParse(req.body);
    if (!body.success) return res.status(400).json({ error: 'Unknown machine' });
    res.setHeader('Cache-Control', 'no-store');
    try {
      const result = await runtime.wake(body.data.instanceId);
      if (result === 'woken') return res.status(202).json({});
      if (result === 'rate_limited') return res.status(429).json({ error: 'Asked to wake this machine too often', code: 'rate_limited' });
      return res.status(404).json({ error: 'No signed-in account here reaches this machine', code: result });
    } catch (error) {
      return refusal(res, error instanceof Error ? error : new Error(String(error)), 'Could not wake the machine');
    }
  });

  app.get(`${BASE}/accounts/:accountId/avatar`, (req, res) => {
    const accountId = accountIdOf(req);
    const avatar = accountId ? runtime.avatar(accountId) : null;
    if (!avatar) return res.status(404).end();
    res.setHeader('Content-Type', avatar.contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return res.end(avatar.bytes);
  });
};
