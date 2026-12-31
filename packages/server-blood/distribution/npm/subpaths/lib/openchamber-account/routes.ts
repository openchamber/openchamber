import express from 'express';
import { z } from 'zod';
import { checkRoutes, connectReadiness } from '@openchamber/account-core';
import { binding } from '../../native.js';
import { AccountUnavailableError } from './runtime.js';
import type { Response } from '../shared/http-contracts.js';
import type * as Routes from '../../../contracts/lib/openchamber-account/routes.js';

const routeError = binding<(code: string) => { status: number; error: string } | null>('core.routeError');
const account = z.string().regex(/^[A-Za-z0-9_-]{1,80}$/);
const target = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/);
const destination = z.object({ instanceId: target, machineDeviceId: target });
const login = z.object({ installId: z.string().trim().min(8).max(128).nullish() });

function failure(res: Response, cause: unknown, fallback: string) {
  if (cause instanceof AccountUnavailableError) {
    const mapped = routeError(cause.reason);
    if (mapped) return res.status(mapped.status).json({ error: mapped.error, code: cause.reason });
  }
  console.warn('[openchamber-account]', fallback, cause instanceof Error ? cause.message : String(cause));
  return res.status(500).json({ error: fallback });
}

export const connectAsThisDevice: typeof Routes.connectAsThisDevice = async (runtime, keys, id, machine) => {
  const ready = await connectReadiness(keys, id, machine, Date.now);
  if (ready.status !== 'ready') return { status: ready.status };
  const grant = await runtime.connectGrant(id, machine.instanceId);
  if (grant.status !== 'ok') return grant;
  const proof = await ready.prove(grant.grant);
  return proof ? { ...grant, proof } : { status: 'needs_enrolment' };
};

export const registerOpenChamberAccountRoutes: typeof Routes.registerOpenChamberAccountRoutes = (app, runtime, keys, allowed) => {
  const root = '/api/openchamber-account';
  const profile = `${root}/accounts/:accountId`;
  const json = () => express.json({ limit: '4kb' });
  app.get(`${root}/status`, (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(runtime.status());
  });
  app.post(`${root}/refresh`, async (_req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    return res.json(await runtime.refresh());
  });
  app.post(`${root}/sign-in`, json(), async (req, res) => {
    try {
      const installId = login.safeParse(req.body).data?.installId ?? null;
      return res.json(await runtime.startSignIn({ installId }));
    } catch (error) { return failure(res, error, 'Sign-in could not start'); }
  });
  app.delete(`${root}/sign-in`, (_req, res) => {
    runtime.cancelSignIn();
    return res.json(runtime.status());
  });
  app.post(`${profile}/sign-out`, async (req, res) => {
    const id = account.safeParse(req.params.accountId).data;
    if (!id) return res.status(400).json({ error: 'Unknown account' });
    try { return res.json(await runtime.signOut(id)); }
    catch (error) { return failure(res, error, 'Sign-out failed'); }
  });
  app.get(`${profile}/machines`, async (req, res) => {
    const id = account.safeParse(req.params.accountId).data;
    if (!id) return res.status(400).json({ error: 'Unknown account' });
    try {
      const machines = await runtime.machines(id);
      if (!machines) return res.status(404).json({ error: 'Not signed in to this account', code: 'not_signed_in' });
      res.setHeader('Cache-Control', 'no-store');
      return res.json({ machines: await checkRoutes(await keys.members(id), machines) });
    } catch (error) { return failure(res, error, 'Could not read the machines of this account'); }
  });
  app.post(`${profile}/connect-grant`, json(), async (req, res) => {
    const id = account.safeParse(req.params.accountId).data;
    const machine = destination.safeParse(req.body).data;
    if (!id || !machine) return res.status(400).json({ error: 'Unknown account or machine' });
    if (!allowed(req, id)) {
      return res.status(403).json({ error: 'Sign in with this account to connect to its machines.', code: 'account_session_required' });
    }
    try {
      res.setHeader('Cache-Control', 'no-store');
      return res.json(await connectAsThisDevice(runtime, keys, id, machine));
    } catch (error) { return failure(res, error, 'Could not ask for a connection'); }
  });
  app.post(`${root}/wake`, json(), async (req, res) => {
    const body = destination.pick({ instanceId: true }).safeParse(req.body).data;
    if (!body) return res.status(400).json({ error: 'Unknown machine' });
    res.setHeader('Cache-Control', 'no-store');
    try {
      const code = await runtime.wake(body.instanceId);
      if (code === 'woken') return res.status(202).json({});
      if (code === 'rate_limited') return res.status(429).json({ error: 'Asked to wake this machine too often', code });
      return res.status(404).json({ error: 'No signed-in account here reaches this machine', code });
    } catch (error) { return failure(res, error, 'Could not wake the machine'); }
  });
  app.get(`${profile}/avatar`, (req, res) => {
    const id = account.safeParse(req.params.accountId).data;
    const image = id && runtime.avatar(id);
    if (!image) return res.status(404).end();
    res.setHeader('Content-Type', image.contentType);
    res.setHeader('Cache-Control', 'private, max-age=3600');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "default-src 'none'");
    return res.end(image.bytes);
  });
};
