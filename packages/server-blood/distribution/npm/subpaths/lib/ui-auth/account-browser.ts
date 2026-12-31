import { randomBytes } from 'node:crypto';
import { fromBase64Url, keyId, KeysApiError, newBrowserLoginChallenge, verifyBrowserLogin } from '@openchamber/account-core';
import express from 'express';
import { z } from 'zod';
import { appendCookie, buildCookie, readCookie } from '../../auth-cookie.js';
import { binding } from '../../native.js';
import type { Request, Response } from '../../../contracts/lib/shared/http-contracts.js';
import type * as API from '../../../contracts/lib/ui-auth/account-browser.js';
export type { AccountBrowserDependencies, BrowserSessionAccount, BrowserStepStart } from '../../../contracts/lib/ui-auth/account-browser.js';

type Step = API.BrowserStepStart & {
  keys: { encPub: string; signPub: string } | null; enrolment: { id: string; expiresAt: number } | null; challenge: string | null; createdAt: number;
};
type Run = (req: Request, res: Response, id: string, step: Step) => Promise<Response | void>;
export const ACCOUNT_BROWSER_PATH = '/auth/account/browser';
export const ACCOUNT_BROWSER_STEP_PARAM = 'account_login';
export const browserDeviceRequest = binding<typeof API.browserDeviceRequest>('uiAuth.browser');
const cookieName = 'oc_account_browser';
const lifetime = 900000;
const encoded = z.string().regex(/^[A-Za-z0-9_-]+$/).max(512);
const keys = z.object({ encPub: encoded, signPub: encoded });
const enrolment = z.object({ id: z.string().regex(/^[A-Za-z0-9_-]{16,64}$/), enrolNonce: encoded, tag: encoded, commit: encoded });
const reveal = z.object({ secret: encoded });
const proof = z.object({ at: z.number().int().min(0), sig: encoded });
const pointId = async (value: string) => { try { return await keyId(fromBase64Url(value)); } catch { return null; } };
export const createAccountBrowserStep: typeof API.createAccountBrowserStep = ({
  browsers, isCurrent, issueUiSession, issueTunnelSession, isSecureRequest, now,
}) => {
  const steps = new Map<string, Step>();
  const cookie = (req: Request, value: string, maxAge: number) =>
    buildCookie({ name: cookieName, value, path: ACCOUNT_BROWSER_PATH, maxAge, secure: isSecureRequest(req) });
  const expired = (step: Step) => step.createdAt <= now() - lifetime;
  const keysApi = ({ apiUrl, device: { token } }: Step) => browsers.keysApi({ apiUrl, token });
  const membersOf = ({ account, device }: Step) => browsers.membership(account.accountId, device.id, null, false);
  function end(req: Request, res: Response, id: string) {
    steps.delete(id);
    appendCookie(res, cookie(req, '', 0));
  }
  function finish(req: Request, res: Response, id: string, reason: string) {
    end(req, res, id);
    return res.json({ state: 'ended', reason });
  }
  async function progressOf(step: Step, { id: enrolmentId, expiresAt }: { id: string; expiresAt: number }) {
    const progress = await keysApi(step).enrolment(enrolmentId).catch(error => {
      if (error instanceof KeysApiError && error.status === 404) return null;
      throw error;
    });
    if (!progress) step.enrolment = null;
    if (!progress || progress.status === 'approved') return null;
    if (progress.status !== 'pending') {
      step.enrolment = null;
      const found = await membersOf(step);
      return 'members' in found ? { state: 'enrol', keyspace: found.members.keyspace, deviceId: step.device.id, ended: progress.status } : null;
    }
    const { challenge: asked } = progress;
    const found = asked ? await membersOf(step) : null;
    const devices = found && 'members' in found ? found.members.devices : [];
    const approver = devices.find(({ id, revoked }) => id === asked?.deviceId && !revoked)?.signPub;
    const challenge = asked && approver ? { nonce: asked.nonce, approverSignPub: approver } : null;
    return { state: 'waiting', enrolmentId, expiresAt, challenge, revealed: !!progress.reveal };
  }
  async function evaluate(step: Step) {
    const { account: { accountId }, device } = step;
    if (!step.keys || device.keyId === null) return { state: 'keys', accountId };
    const waiting = step.enrolment && await progressOf(step, step.enrolment);
    if (waiting) return waiting;
    const result = await browsers.membership(accountId, device.id, step.keys.signPub, true);
    if (result.status === 'unavailable') return { state: 'unavailable', reason: result.reason };
    if (result.status === 'revoked' || result.status === 'other_key') {
      browsers.drop(accountId, device.keyId);
      return { state: 'ended', reason: 'removed' };
    }
    const { keyspace, incarnation } = result.members;
    if (result.status === 'absent') {
      if (!step.enrolment) return { state: 'enrol', keyspace, deviceId: device.id, ended: null };
      return { state: 'waiting', enrolmentId: step.enrolment.id, expiresAt: step.enrolment.expiresAt, challenge: null, revealed: true };
    }
    step.challenge ??= newBrowserLoginChallenge();
    return { state: 'prove', keyspace, incarnation, instanceId: step.instanceId, deviceId: device.id, challenge: step.challenge };
  }
  const respond: Run = async (req, res, id, step) => {
    const answer = await evaluate(step);
    if (answer.state === 'ended') end(req, res, id);
    return res.json({ ...answer, accountId: step.account.accountId });
  };
  const route = (run: Run) => async (req: Request, res: Response, next: (error?: Error) => void) => {
    res.setHeader('Cache-Control', 'no-store');
    const id = readCookie(req.headers.cookie, cookieName);
    const step = steps.get(id);
    if (!step || expired(step)) return res.status(404).json({ state: 'ended', reason: 'expired' });
    if (!isCurrent(step.account)) return finish(req, res, id, 'signed_out');
    try { return await run(req, res, id, step); } catch (error) {
      if (error instanceof KeysApiError) return res.status(502).json({ state: 'unavailable', reason: 'unknown' });
      return next(error instanceof Error ? error : new Error(String(error)));
    }
  };
  return {
    open(req, start) {
      for (const [id, step] of steps) if (expired(step)) steps.delete(id);
      for (const id of steps.keys()) {
        if (steps.size < 64) break;
        steps.delete(id);
      }
      const id = randomBytes(24).toString('base64url');
      steps.set(id, { ...start, keys: null, enrolment: null, challenge: null, createdAt: now() });
      return cookie(req, id, lifetime / 1000);
    },
    register(app) {
      const json = express.json({ limit: '4kb' });
      app.get(ACCOUNT_BROWSER_PATH, route(respond));
      app.post(`${ACCOUNT_BROWSER_PATH}/keys`, json, route(async (req, res, id, step) => {
        const { data } = keys.safeParse(req.body);
        const signId = data ? await pointId(data.signPub) : null;
        if (!data || !signId || !await pointId(data.encPub)) return res.status(400).json({ error: 'bad_keys' });
        const { device, account: { accountId }, apiUrl } = step;
        if (device.keyId !== null && device.keyId !== signId) return finish(req, res, id, 'refused');
        if (device.keyId === null) {
          browsers.save(accountId, signId, { deviceId: device.id, token: device.token, apiUrl, ...data });
          device.keyId = signId;
        }
        step.keys = data;
        return respond(req, res, id, step);
      }));
      app.post(`${ACCOUNT_BROWSER_PATH}/enrolment`, json, route(async (req, res, id, step) => {
        const { data } = enrolment.safeParse(req.body);
        if (!data || !step.keys) return res.status(400).json({ error: 'bad_enrolment' });
        const { encPub, signPub } = step.keys;
        const created = await keysApi(step).createEnrolment({ ...data, encPub, signPub });
        const present = steps.get(id) === step;
        const late = expired(step);
        if (!present || late || !isCurrent(step.account)) {
          if (present) end(req, res, id);
          await keysApi(step).cancelEnrolment(data.id).catch(() => {});
          return res.json({ state: 'ended', reason: !present ? 'cancelled' : late ? 'expired' : 'signed_out' });
        }
        step.enrolment = { id: data.id, expiresAt: created.expiresAt * 1000 };
        return respond(req, res, id, step);
      }));
      app.post(`${ACCOUNT_BROWSER_PATH}/enrolment/reveal`, json, route(async (req, res, id, step) => {
        const { data } = reveal.safeParse(req.body);
        if (!data || !step.enrolment) return res.status(400).json({ error: 'bad_reveal' });
        await keysApi(step).revealEnrolment(step.enrolment.id, data.secret);
        return respond(req, res, id, step);
      }));
      app.post(`${ACCOUNT_BROWSER_PATH}/prove`, json, route(async (req, res, id, step) => {
        const { data } = proof.safeParse(req.body);
        const { challenge, keys: pair, device, instanceId, account: { accountId } } = step;
        if (!data || !challenge || !pair || device.keyId === null) return res.status(400).json({ error: 'bad_proof' });
        step.challenge = null;
        const revision = browsers.revision(accountId);
        const result = await browsers.membership(accountId, device.id, pair.signPub, true);
        if (!('members' in result)) return res.json({ state: 'unavailable', reason: result.reason });
        const checked = await verifyBrowserLogin({
          members: result.members, instanceId, browserDeviceId: device.id, signPub: pair.signPub, challenge, ...data, now: now(),
        });
        if (!checked.ok) {
          const gone = checked.reason === 'revoked' || checked.reason === 'other_key';
          if (gone) browsers.drop(accountId, device.keyId);
          return finish(req, res, id, gone ? 'removed' : 'refused');
        }
        if (steps.get(id) !== step) return res.json({ state: 'ended', reason: 'cancelled' });
        if (expired(step)) return finish(req, res, id, 'expired');
        if (!isCurrent(step.account)) return finish(req, res, id, 'signed_out');
        if (!browsers.vouch(accountId, device.id, revision)) return finish(req, res, id, 'removed');
        const issue = step.tunnel ? issueTunnelSession : issueUiSession;
        const issued = await issue(req, res, { ...step.account, browserDeviceId: device.id });
        end(req, res, id);
        return res.json(issued ? { state: 'done', returnPath: step.returnPath } : { state: 'unavailable', reason: 'unknown' });
      }));
      app.delete(ACCOUNT_BROWSER_PATH, route(async (req, res, id, step) => {
        end(req, res, id);
        if (step.enrolment) await keysApi(step).cancelEnrolment(step.enrolment.id).catch(() => {});
        return res.json({ state: 'ended', reason: 'cancelled' });
      }));
    },
  };
};
