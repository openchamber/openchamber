import crypto from 'crypto';
import express from 'express';
import { z } from 'zod';
import { fromBase64Url, keyId, KeysApiError, newBrowserLoginChallenge, verifyBrowserLogin } from '@openchamber/account-core';

import type { Application, Request, Response } from '../shared/http-contracts.js';
import { resolveBasePath, withBasePath } from '../shared/base-path.js';
import type { BrowserDeviceRequest } from '../openchamber-account/api-client.js';
import type { BrowserDevices } from '../openchamber-account/browser-devices.js';
import type { PasskeyAccount } from './ui-passkeys.js';

export const ACCOUNT_BROWSER_PATH = '/auth/account/browser';
export const ACCOUNT_BROWSER_STEP_PARAM = 'account_login';
const STEP_COOKIE = 'oc_account_browser';
const STEP_TTL_MS = 15 * 60_000;
const MAX_STEPS = 64;

export type BrowserSessionAccount = PasskeyAccount & { browserDeviceId: string };

type Step = {
  account: PasskeyAccount;
  tunnel: boolean;
  returnPath: string;
  instanceId: string;
  apiUrl: string;
  device: { id: string; token: string; keyId: string | null };
  keys: { encPub: string; signPub: string } | null;
  enrolment: { id: string; expiresAt: number } | null;
  challenge: string | null;
  createdAt: number;
};

export type BrowserStepStart = Omit<Step, 'keys' | 'enrolment' | 'challenge' | 'createdAt'>;

type StepAnswer =
  | { state: 'keys'; accountId: string }
  | { state: 'enrol'; keyspace: string; deviceId: string; ended: 'denied' | 'expired' | 'failed' | 'cancelled' | 'gone' | null }
  | { state: 'waiting'; enrolmentId: string; expiresAt: number; challenge: { nonce: string; approverSignPub: string } | null; revealed: boolean }
  | { state: 'prove'; keyspace: string; incarnation: string; instanceId: string; deviceId: string; challenge: string }
  | { state: 'unavailable'; reason: 'needs_setup' | 'not_ready' | 'unknown' }
  | { state: 'ended'; reason: 'removed' | 'refused' };

export type AccountBrowserDependencies = {
  browsers: BrowserDevices;
  isCurrent: (account: PasskeyAccount) => boolean;
  issueUiSession: (req: Request, res: Response, account: BrowserSessionAccount) => Promise<boolean>;
  issueTunnelSession: (req: Request, res: Response, account: BrowserSessionAccount) => Promise<boolean>;
  isSecureRequest: (req: Request) => boolean;
  now: () => number;
};

const setCookieHeader = z.union([z.string().transform((value) => [value]), z.array(z.string())]).catch([]);
const b64 = z.string().regex(/^[A-Za-z0-9_-]+$/).max(512);
const keysBody = z.object({ encPub: b64, signPub: b64 });
const enrolmentBody = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/), enrolNonce: b64, tag: b64, commit: b64 });
const revealBody = z.object({ secret: b64 });
const proveBody = z.object({ at: z.number().int().min(0), sig: b64 });

const BROWSERS: Array<[RegExp, string]> = [[/Edg\//, 'Edge'], [/Firefox\//, 'Firefox'], [/Chrome\//, 'Chrome'], [/Safari\//, 'Safari']];
const SYSTEMS: Array<[RegExp, string, string]> = [
  [/iPhone|iPad/, 'iOS', 'ios'], [/Android/, 'Android', 'android'], [/Mac OS X/, 'macOS', 'macos'], [/Windows/, 'Windows', 'windows'], [/Linux/, 'Linux', 'linux'],
];

export const browserDeviceRequest = (userAgent: string): BrowserDeviceRequest => {
  const browser = BROWSERS.find(([pattern]) => pattern.test(userAgent))?.[1] ?? 'Browser';
  const system = SYSTEMS.find(([pattern]) => pattern.test(userAgent));
  return { name: system ? `${browser} on ${system[1]}` : browser, platform: system?.[2] ?? 'web' };
};

const rawPointId = async (value: string) => {
  try {
    return await keyId(fromBase64Url(value));
  } catch {
    return null;
  }
};

const readCookie = (req: Request) => {
  for (const segment of z.string().catch('').parse(req.headers.cookie).split(';')) {
    const [key, ...rest] = segment.split('=');
    if (key?.trim() === STEP_COOKIE) return rest.join('=').trim();
  }
  return '';
};

export const createAccountBrowserStep = ({ browsers, isCurrent, issueUiSession, issueTunnelSession, isSecureRequest, now }: AccountBrowserDependencies) => {
  const steps = new Map<string, Step>();
  const cookiePath = withBasePath(resolveBasePath(process.env), ACCOUNT_BROWSER_PATH);

  const cookie = (req: Request, value: string, maxAgeSeconds: number) => [
    `${STEP_COOKIE}=${value}`, `Path=${cookiePath}`, 'HttpOnly', 'SameSite=Strict', `Max-Age=${maxAgeSeconds}`, ...(isSecureRequest(req) ? ['Secure'] : []),
  ].join('; ');

  const sweep = () => {
    for (const [id, step] of steps) if (step.createdAt <= now() - STEP_TTL_MS) steps.delete(id);
    while (steps.size >= MAX_STEPS) {
      const oldest = steps.keys().next().value;
      if (oldest === undefined) break;
      steps.delete(oldest);
    }
  };

  const stepOpen = (id: string, step: Step) => steps.get(id) === step && step.createdAt > now() - STEP_TTL_MS;

  const current = (req: Request) => {
    const id = readCookie(req);
    const step = id ? steps.get(id) : undefined;
    if (!step || step.createdAt <= now() - STEP_TTL_MS) return null;
    return { id, step };
  };

  const end = (req: Request, res: Response, id: string) => {
    steps.delete(id);
    res.setHeader('Set-Cookie', [...setCookieHeader.parse(res.getHeader('Set-Cookie')), cookie(req, '', 0)]);
  };

  const keysApi = (step: Step) => browsers.keysApi({ apiUrl: step.apiUrl, token: step.device.token });

  const enrolmentProgress = async (step: Step, enrolment: { id: string; expiresAt: number }): Promise<StepAnswer | null> => {
    let progress: Awaited<ReturnType<ReturnType<typeof keysApi>['enrolment']>>;
    try {
      progress = await keysApi(step).enrolment(enrolment.id);
    } catch (error) {
      if (!(error instanceof KeysApiError && error.status === 404)) throw error;
      step.enrolment = null;
      return null;
    }
    if (progress.status === 'approved') return null;
    if (progress.status !== 'pending') {
      step.enrolment = null;
      const members = await browsers.membership(step.account.accountId, step.device.id, null, false);
      return 'members' in members ? { state: 'enrol', keyspace: members.members.keyspace, deviceId: step.device.id, ended: progress.status } : null;
    }
    const members = progress.challenge ? await browsers.membership(step.account.accountId, step.device.id, null, false) : null;
    const approver = members && 'members' in members && progress.challenge
      ? members.members.devices.find((device) => device.id === progress.challenge?.deviceId && !device.revoked)?.signPub ?? null
      : null;
    return {
      state: 'waiting', enrolmentId: enrolment.id, expiresAt: enrolment.expiresAt,
      challenge: progress.challenge && approver ? { nonce: progress.challenge.nonce, approverSignPub: approver } : null, revealed: Boolean(progress.reveal),
    };
  };

  const evaluate = async (step: Step): Promise<StepAnswer> => {
    if (!step.keys || step.device.keyId === null) return { state: 'keys', accountId: step.account.accountId };
    if (step.enrolment) {
      const waiting = await enrolmentProgress(step, step.enrolment);
      if (waiting) return waiting;
    }
    const result = await browsers.membership(step.account.accountId, step.device.id, step.keys.signPub, true);
    if (result.status === 'unavailable') return { state: 'unavailable', reason: result.reason };
    if (result.status === 'revoked' || result.status === 'other_key') {
      browsers.drop(step.account.accountId, step.device.keyId);
      return { state: 'ended', reason: 'removed' };
    }
    if (result.status === 'absent') {
      if (step.enrolment) return { state: 'waiting', enrolmentId: step.enrolment.id, expiresAt: step.enrolment.expiresAt, challenge: null, revealed: true };
      return { state: 'enrol', keyspace: result.members.keyspace, deviceId: step.device.id, ended: null };
    }
    step.challenge ??= newBrowserLoginChallenge();
    return {
      state: 'prove', keyspace: result.members.keyspace, incarnation: result.members.incarnation, instanceId: step.instanceId, deviceId: step.device.id, challenge: step.challenge,
    };
  };

  const respond = async (req: Request, res: Response, id: string, step: Step) => {
    const answer = await evaluate(step);
    if (answer.state === 'ended') end(req, res, id);
    return res.json({ ...answer, accountId: step.account.accountId });
  };

  const route = (run: (req: Request, res: Response, id: string, step: Step) => Promise<Response | void>) => async (req: Request, res: Response, next: (error?: Error) => void) => {
    res.setHeader('Cache-Control', 'no-store');
    const found = current(req);
    if (!found) return res.status(404).json({ state: 'ended', reason: 'expired' });
    if (!isCurrent(found.step.account)) {
      end(req, res, found.id);
      return res.json({ state: 'ended', reason: 'signed_out' });
    }
    try {
      return await run(req, res, found.id, found.step);
    } catch (error) {
      if (error instanceof KeysApiError) return res.status(502).json({ state: 'unavailable', reason: 'unknown' });
      return next(error instanceof Error ? error : new Error(String(error)));
    }
  };

  const open = (req: Request, start: BrowserStepStart) => {
    sweep();
    const id = crypto.randomBytes(24).toString('base64url');
    steps.set(id, { ...start, keys: null, enrolment: null, challenge: null, createdAt: now() });
    return cookie(req, id, STEP_TTL_MS / 1000);
  };

  const register = (app: Application) => {
    const json = express.json({ limit: '4kb' });

    app.get(ACCOUNT_BROWSER_PATH, route((req, res, id, step) => respond(req, res, id, step)));

    app.post(`${ACCOUNT_BROWSER_PATH}/keys`, json, route(async (req, res, id, step) => {
      const body = keysBody.safeParse(req.body);
      const signId = body.success ? await rawPointId(body.data.signPub) : null;
      if (!body.success || !signId || !await rawPointId(body.data.encPub)) return res.status(400).json({ error: 'bad_keys' });
      if (step.device.keyId !== null && step.device.keyId !== signId) {
        end(req, res, id);
        return res.json({ state: 'ended', reason: 'refused' });
      }
      if (step.device.keyId === null) {
        browsers.save(step.account.accountId, signId, { deviceId: step.device.id, token: step.device.token, apiUrl: step.apiUrl, ...body.data });
        step.device.keyId = signId;
      }
      step.keys = body.data;
      return respond(req, res, id, step);
    }));

    app.post(`${ACCOUNT_BROWSER_PATH}/enrolment`, json, route(async (req, res, id, step) => {
      const body = enrolmentBody.safeParse(req.body);
      if (!body.success || !step.keys) return res.status(400).json({ error: 'bad_enrolment' });
      const created = await keysApi(step).createEnrolment({ ...body.data, encPub: step.keys.encPub, signPub: step.keys.signPub });
      if (!stepOpen(id, step) || !isCurrent(step.account)) {
        const present = steps.get(id) === step;
        const expired = present && !stepOpen(id, step);
        if (present) end(req, res, id);
        await keysApi(step).cancelEnrolment(body.data.id).catch(() => 'ended');
        return res.json({ state: 'ended', reason: present ? (expired ? 'expired' : 'signed_out') : 'cancelled' });
      }
      step.enrolment = { id: body.data.id, expiresAt: created.expiresAt * 1000 };
      return respond(req, res, id, step);
    }));

    app.post(`${ACCOUNT_BROWSER_PATH}/enrolment/reveal`, json, route(async (req, res, id, step) => {
      const body = revealBody.safeParse(req.body);
      if (!body.success || !step.enrolment) return res.status(400).json({ error: 'bad_reveal' });
      await keysApi(step).revealEnrolment(step.enrolment.id, body.data.secret);
      return respond(req, res, id, step);
    }));

    app.post(`${ACCOUNT_BROWSER_PATH}/prove`, json, route(async (req, res, id, step) => {
      const body = proveBody.safeParse(req.body);
      const challenge = step.challenge;
      if (!body.success || !challenge || !step.keys || step.device.keyId === null) return res.status(400).json({ error: 'bad_proof' });
      step.challenge = null;
      const revision = browsers.revision(step.account.accountId);
      const result = await browsers.membership(step.account.accountId, step.device.id, step.keys.signPub, true);
      if (!('members' in result)) return res.json({ state: 'unavailable', reason: result.reason });
      const checked = await verifyBrowserLogin({
        members: result.members, instanceId: step.instanceId, browserDeviceId: step.device.id, signPub: step.keys.signPub, challenge, ...body.data, now: now(),
      });
      if (!checked.ok) {
        if (checked.reason === 'revoked' || checked.reason === 'other_key') browsers.drop(step.account.accountId, step.device.keyId);
        end(req, res, id);
        return res.json({ state: 'ended', reason: checked.reason === 'revoked' || checked.reason === 'other_key' ? 'removed' : 'refused' });
      }
      if (steps.get(id) !== step) return res.json({ state: 'ended', reason: 'cancelled' });
      if (!stepOpen(id, step)) {
        end(req, res, id);
        return res.json({ state: 'ended', reason: 'expired' });
      }
      if (!isCurrent(step.account)) {
        end(req, res, id);
        return res.json({ state: 'ended', reason: 'signed_out' });
      }
      const account = { ...step.account, browserDeviceId: step.device.id };
      if (!browsers.vouch(account.accountId, account.browserDeviceId, revision)) {
        end(req, res, id);
        return res.json({ state: 'ended', reason: 'removed' });
      }
      const issued = step.tunnel ? await issueTunnelSession(req, res, account) : await issueUiSession(req, res, account);
      end(req, res, id);
      return issued ? res.json({ state: 'done', returnPath: step.returnPath }) : res.json({ state: 'unavailable', reason: 'unknown' });
    }));

    app.delete(ACCOUNT_BROWSER_PATH, route(async (req, res, id, step) => {
      end(req, res, id);
      if (step.enrolment) await keysApi(step).cancelEnrolment(step.enrolment.id).catch(() => 'ended');
      return res.json({ state: 'ended', reason: 'cancelled' });
    }));
  };

  return { open, register };
};
