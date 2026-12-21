import crypto from 'node:crypto';
import { Readable } from 'node:stream';
import express from 'express';
import { afterEach, describe, expect, it } from 'vitest';

import { deriveServerId } from '../relay/signing-key.js';
import { createPairedEnrolments, registerEnrolmentClaimRoute } from './enrolment-claim.js';

const servers = [];

afterEach(async () => {
  for (const server of servers.splice(0)) await new Promise((resolve) => server.close(resolve));
});

function identity() {
  const signing = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const signingPublicJwk = signing.publicKey.export({ format: 'jwk' });
  return {
    serverId: deriveServerId({ crypto }, signingPublicJwk), signingPublicJwk,
    sign: (message) => crypto.sign('sha256', Buffer.from(message), { key: signing.privateKey, dsaEncoding: 'ieee-p1363' }).toString('base64url'),
  };
}

const key = () => crypto.randomBytes(65).toString('base64url');
const claim = { enrolmentId: 'enr_machine', deviceId: 'dev_machine', encPub: key(), signPub: key(), code: 'ABCD-EFGH-JKMN' };

async function machineServer({ signer, hub, waiting = claim, consents = true }) {
  const app = express();
  registerEnrolmentClaimRoute(app, {
    express,
    keys: () => ({ enrolmentClaim: async (accountId) => (accountId === 'acc' ? waiting : null) }),
    identity: async () => signer,
    hubOf: async () => ({ hub: hub.serverId }),
    hubConsents: async () => consents,
  });
  const server = await new Promise((resolve) => { const started = app.listen(0, '127.0.0.1', () => resolve(started)); });
  servers.push(server);
  const { port } = server.address();
  const call = async (_nodeId, request) => {
    const answer = await fetch(`http://127.0.0.1:${port}${request.path}`, { method: request.method, headers: request.headers, body: request.body });
    return { status: answer.status, body: Readable.from([Buffer.from(await answer.arrayBuffer())]) };
  };
  return Object.assign(call, { port });
}

async function sweepOnce({ machine, hub, requestNode, pendingId = claim.enrolmentId }) {
  const approved = [];
  const paired = createPairedEnrolments({
    keys: () => ({
      refresh: async () => [{ accountId: 'acc', keys: 'ready', pendingEnrolments: [{ id: pendingId, deviceId: claim.deviceId }] }],
      onChannel: () => () => true,
      approveVouched: async (accountId, vouched) => {
        approved.push({ accountId, vouched });
        return { approved: true };
      },
    }),
    knownNodes: async () => [{ id: 'node1', name: 'vps', serverId: machine.serverId, source: 'pairing', removal: null }],
    requestNode,
    ownServerId: async () => hub.serverId,
    isBlocked: () => false,
    logger: { warn: () => {}, info: () => {} },
  });
  paired.run();
  await paired.idle();
  return approved;
}

describe('a hub approving its own machine into the account', () => {
  it('approves the request the machine signed, with its keys and code', async () => {
    const [machine, hub] = [identity(), identity()];
    const approved = await sweepOnce({ machine, hub, requestNode: await machineServer({ signer: machine, hub }) });
    expect(approved).toEqual([{ accountId: 'acc', vouched: claim }]);
  });

  it('ignores a claim signed by any server other than the one the hub pinned for that machine', async () => {
    const [machine, hub, intruder] = [identity(), identity(), identity()];
    const approved = await sweepOnce({ machine, hub, requestNode: await machineServer({ signer: intruder, hub }) });
    expect(approved).toEqual([]);
  });

  it('ignores a claim made out to another hub', async () => {
    const [machine, hub, otherHub] = [identity(), identity(), identity()];
    const approved = await sweepOnce({ machine, hub, requestNode: await machineServer({ signer: machine, hub: otherHub }) });
    expect(approved).toEqual([]);
  });

  it('gives no claim, under any spelling of the route, to a hub nobody on the machine let in', async () => {
    const [machine, hub] = [identity(), identity()];
    const { port } = await machineServer({ signer: machine, hub, consents: false });
    const body = JSON.stringify({ accountId: 'acc', nonce: 'A'.repeat(43) });
    for (const variant of ['', '/', '?x=1', '/?x=1']) {
      for (const route of ['/api/openchamber/node/account-enrolment-claim', '/API/OpenChamber/Node/Account-Enrolment-Claim']) {
        const answer = await fetch(`http://127.0.0.1:${port}${route}${variant}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
        expect({ route: `${route}${variant}`, status: answer.status, code: (await answer.json().catch(() => ({}))).code }).toMatchObject({ status: 403, code: 'consent_required' });
      }
    }
    for (const variant of ['//api/openchamber/node/account-enrolment-claim', '/api/openchamber/node/account%2Denrolment-claim']) {
      const answer = await fetch(`http://127.0.0.1:${port}${variant}`, { method: 'POST', headers: { 'content-type': 'application/json' }, body });
      expect(answer.status, variant).not.toBe(200);
    }
  });

  it('leaves a pending request alone when the machine waits on a different one', async () => {
    const [machine, hub] = [identity(), identity()];
    const approved = await sweepOnce({ machine, hub, requestNode: await machineServer({ signer: machine, hub }), pendingId: 'enr_listed_by_service' });
    expect(approved).toEqual([]);
  });
});
