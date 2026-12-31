import crypto from 'node:crypto';
import { KeysActionError } from '@openchamber/account-core';
import { z } from 'zod';
import { callNodeJson } from './node-call.js';
import { openEnvelope, signEnvelope } from './signed-envelope.js';
import type { NodeRecord } from '../nodes/registry.js';
import type { Response } from '../shared/http-contracts.js';
import type * as API from '../../../contracts/lib/machine-work/enrolment-claim.js';
export type { PairedEnrolmentsDependencies } from '../../../contracts/lib/machine-work/enrolment-claim.js';

export const ENROLMENT_CLAIM_ROUTE = '/api/openchamber/node/account-enrolment-claim';
type ApprovingKeys = NonNullable<ReturnType<API.PairedEnrolmentsDependencies['keys']>>;
const domain = 'openchamber-enrolment-claim-v1';
const id = z.string().regex(/^[\w-]{1,64}$/);
const key = z.string().regex(/^[\w-]{80,100}$/);
const question = z.object({ accountId: id, nonce: z.string().regex(/^[\w-]{43}$/) });
const claim = z.object({ accountId: id, enrolmentId: id, deviceId: id, encPub: key, signPub: key, code: z.string().min(12).max(16) });
const contextOf = ({ accountId, nonce }: z.output<typeof question>) => `${accountId}:${nonce}`;
const refuse = (res: Response, status: number, code: string, error: string) => res.status(status).json({ error, code });

export const registerEnrolmentClaimRoute: typeof API.registerEnrolmentClaimRoute = (app, { express, keys, identity, hubOf, hubConsents }) => {
  app.post(ENROLMENT_CLAIM_ROUTE, express.json({ limit: '2kb' }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await hubOf(req);
    if (!caller) return refuse(res, 403, 'hub_only', 'Only a hub asks for this');
    if (!await hubConsents(req)) {
      return refuse(res, 403, 'consent_required', 'Nobody on this computer has allowed setting it up with an account');
    }
    const input = question.safeParse(req.body).data;
    if (!input) return refuse(res, 400, 'invalid_request', 'Name the account');
    const { accountId } = input;
    const found = await keys()?.enrolmentClaim(accountId).catch(() => null);
    if (!found) return refuse(res, 404, 'no_enrolment', 'This computer is not waiting to join that account');
    return res.json(signEnvelope(await identity(), domain, caller.hub, contextOf(input), { accountId, ...found }));
  });
};

export const createPairedEnrolments: typeof API.createPairedEnrolments = ({
  keys, knownNodes, requestNode, ownServerId, isBlocked, logger = console,
}) => {
  const settled = new Set<string>();
  let current: Promise<void> | null = null;
  let again = false;
  let unsubscribe: (() => void) | null = null;
  async function claimOf(node: NodeRecord, accountId: string, hub: string) {
    const input = { accountId, nonce: crypto.randomBytes(32).toString('base64url') };
    const answer = await callNodeJson(requestNode, node.id, 'POST', ENROLMENT_CLAIM_ROUTE, input, { timeoutMs: 15000 }).catch(() => null);
    if (answer?.status !== 200) return null;
    const data = claim.safeParse(openEnvelope(answer.body, domain, node.serverId, hub, contextOf(input))).data;
    return data?.accountId === accountId ? data : null;
  }
  async function admit(runtime: ApprovingKeys, nodes: NodeRecord[], accountId: string, enrolment: string, hub: string) {
    for (const node of nodes) {
      const found = await claimOf(node, accountId, hub);
      if (found?.enrolmentId !== enrolment) continue;
      const { accountId: _accountId, ...vouched } = found;
      try {
        const result = await runtime.approveVouched(accountId, vouched);
        if (result) settled.add(enrolment);
        if (result?.approved) logger.info(`[machine-work] added ${node.name} to the account's storage`);
      } catch (error) {
        if (error instanceof KeysActionError && (error.code === 'claim-mismatch' || error.code === 'enrolment-ended')) settled.add(enrolment);
        logger.warn(`[machine-work] could not add ${node.name} to the account: ${error instanceof Error ? error.message : error}`);
      }
      return;
    }
  }
  async function sweep() {
    const runtime = keys();
    const hub = await ownServerId();
    if (!runtime || !hub || isBlocked()) return;
    const accounts = (await runtime.refresh()).filter(entry => entry.keys === 'ready' && entry.pendingEnrolments.length);
    if (!accounts.length) return;
    const nodes = (await knownNodes()).filter(node => node.source !== 'account' && !node.removal);
    for (const { accountId, pendingEnrolments } of accounts) {
      for (const pending of pendingEnrolments) if (!settled.has(pending.id)) await admit(runtime, nodes, accountId, pending.id, hub);
    }
  }
  function run() {
    if (current) {
      again = true;
      return;
    }
    current = sweep().catch(error => {
      logger.warn(`[machine-work] checking machines waiting to join the account failed: ${error instanceof Error ? error.message : error}`);
    }).finally(() => {
      const repeat = again;
      current = null;
      again = false;
      if (repeat) run();
    });
  }
  return {
    run,
    idle: () => current ?? Promise.resolve(),
    start() {
      unsubscribe = keys()?.onChannel((_account, { t }) => { if (t === 'enrolment' || t === 'open') run(); }) ?? null;
    },
    stop() {
      unsubscribe?.();
      unsubscribe = null;
    },
  };
};
