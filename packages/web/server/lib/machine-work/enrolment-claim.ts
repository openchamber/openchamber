import crypto from 'node:crypto';

import { KeysActionError, type AccountKeysRuntime } from '@openchamber/account-core';
import { z } from 'zod';

import type { NodeRecord } from '../nodes/registry.js';
import type { RelayIdentity } from '../relay/identity.js';
import type { Application, ExpressFactory, Request } from '../shared/http-contracts.js';
import { callNodeJson, type RequestNode } from './node-call.js';
import { openEnvelope, signEnvelope } from './signed-envelope.js';


export const ENROLMENT_CLAIM_ROUTE = '/api/openchamber/node/account-enrolment-claim';
const DOMAIN = 'openchamber-enrolment-claim-v1';
const ID = /^[A-Za-z0-9_-]{1,64}$/;
const KEY = /^[A-Za-z0-9_-]{80,100}$/;

const askSchema = z.object({ accountId: z.string().regex(ID), nonce: z.string().regex(/^[A-Za-z0-9_-]{43}$/) });
const claimSchema = z.object({
  accountId: z.string().regex(ID), enrolmentId: z.string().regex(ID), deviceId: z.string().regex(ID),
  encPub: z.string().regex(KEY), signPub: z.string().regex(KEY), code: z.string().min(12).max(16),
});

type Keys = Pick<AccountKeysRuntime, 'enrolmentClaim'>;
type HubCaller = { hub: string };

export function registerEnrolmentClaimRoute(app: Application, { express, keys, identity, hubOf, hubConsents }: {
  express: ExpressFactory;
  keys: () => Keys | null;
  identity: () => Promise<RelayIdentity>;
  hubOf: (req: Request) => Promise<HubCaller | null>;
  hubConsents: (req: Request) => Promise<boolean>;
}) {
  app.post(ENROLMENT_CLAIM_ROUTE, express.json({ limit: '2kb' }), async (req, res) => {
    res.setHeader('Cache-Control', 'no-store');
    const caller = await hubOf(req);
    if (!caller) return res.status(403).json({ error: 'Only a hub asks for this', code: 'hub_only' });
    if (!await hubConsents(req)) return res.status(403).json({ error: 'Nobody on this computer has allowed setting it up with an account', code: 'consent_required' });
    const asked = askSchema.safeParse(req.body);
    if (!asked.success) return res.status(400).json({ error: 'Name the account', code: 'invalid_request' });
    const claim = await keys()?.enrolmentClaim(asked.data.accountId).catch(() => null) ?? null;
    if (!claim) return res.status(404).json({ error: 'This computer is not waiting to join that account', code: 'no_enrolment' });
    return res.json(signEnvelope(await identity(), DOMAIN, caller.hub, `${asked.data.accountId}:${asked.data.nonce}`, { accountId: asked.data.accountId, ...claim }));
  });
}

type ApprovingKeys = Pick<AccountKeysRuntime, 'status' | 'refresh' | 'onChannel' | 'approveVouched'>;

export interface PairedEnrolmentsDependencies {
  keys: () => ApprovingKeys | null;
  knownNodes: () => Promise<NodeRecord[]>;
  requestNode: RequestNode;
  ownServerId: () => Promise<string | null>;
  isBlocked: () => boolean;
  logger?: Pick<Console, 'warn' | 'info'>;
}

export function createPairedEnrolments({ keys, knownNodes, requestNode, ownServerId, isBlocked, logger = console }: PairedEnrolmentsDependencies) {
  const settled = new Set<string>();
  let running: Promise<void> | null = null;
  let again = false;
  let unsubscribe: (() => void) | null = null;

  const askNode = async (node: NodeRecord, accountId: string, hub: string) => {
    const nonce = crypto.randomBytes(32).toString('base64url');
    const answer = await callNodeJson(requestNode, node.id, 'POST', ENROLMENT_CLAIM_ROUTE, { accountId, nonce }, { timeoutMs: 15_000 }).catch(() => null);
    const body = answer?.status === 200 ? openEnvelope(answer.body, DOMAIN, node.serverId, hub, `${accountId}:${nonce}`) : null;
    const claim = claimSchema.safeParse(body);
    return claim.success && claim.data.accountId === accountId ? claim.data : null;
  };

  const sweep = async () => {
    const runtime = keys();
    const hub = await ownServerId();
    if (!runtime || !hub || isBlocked()) return;
    const waiting = (await runtime.refresh()).filter((entry) => entry.keys === 'ready' && entry.pendingEnrolments.length > 0);
    if (waiting.length === 0) return;
    const nodes = (await knownNodes()).filter((node) => node.source !== 'account' && !node.removal);
    for (const entry of waiting) {
      for (const pending of entry.pendingEnrolments) {
        if (settled.has(pending.id)) continue;
        for (const node of nodes) {
          const claim = await askNode(node, entry.accountId, hub);
          if (claim?.enrolmentId !== pending.id) continue;
          const { accountId, ...vouched } = claim;
          const result = await runtime.approveVouched(accountId, vouched).catch((error) => {
            if (error instanceof KeysActionError && (error.code === 'claim-mismatch' || error.code === 'enrolment-ended')) settled.add(pending.id);
            logger.warn(`[machine-work] could not add ${node.name} to the account: ${error instanceof Error ? error.message : error}`);
            return null;
          });
          if (result) settled.add(pending.id);
          if (result?.approved) logger.info(`[machine-work] added ${node.name} to the account's storage`);
          break;
        }
      }
    }
  };

  const run = () => {
    if (running) {
      again = true;
      return;
    }
    running = sweep().catch((error) => {
      logger.warn(`[machine-work] checking machines waiting to join the account failed: ${error instanceof Error ? error.message : error}`);
    }).finally(() => {
      running = null;
      if (again) {
        again = false;
        run();
      }
    });
  };

  return {
    start() {
      unsubscribe = keys()?.onChannel((_accountId, message) => {
        if (message.t === 'enrolment' || message.t === 'open') run();
      }) ?? null;
    },
    stop() {
      unsubscribe?.();
      unsubscribe = null;
    },
    run,
    idle: () => running ?? Promise.resolve(),
  };
}
