import crypto from 'node:crypto';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';

import express from 'express';
import request from 'supertest';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { createClientPairingRuntime } from '../client-auth/pairing.js';
import { createRemoteClientAuthRuntime } from '../client-auth/remote-clients.js';
import { ACCOUNT_CONSENT_MS, createAccountConsent } from './account-consent.js';
import { provisionWithAccount } from './provision.js';

const HUB = 'hubServerIdAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA';
const roots = [];

afterEach(async () => {
  for (const root of roots.splice(0)) await fs.rm(root, { recursive: true, force: true });
});

const makeMachine = async () => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'oc-account-consent-'));
  roots.push(dir);
  const clients = createRemoteClientAuthRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'clients.json') });
  const pairing = createClientPairingRuntime({ fsPromises: fs, path, crypto, storePath: path.join(dir, 'pairing.json'), remoteClientAuthRuntime: clients });
  let time = 1_000_000;
  const broadcast = vi.fn();
  const consent = createAccountConsent({
    clientOfToken: async (token, req) => {
      const authenticated = await clients.authenticateBearerToken(token, req);
      return authenticated?.client ? { id: authenticated.client.id, label: authenticated.client.label, clientKind: authenticated.client.clientKind, authMethod: authenticated.client.authMethod } : null;
    },
    broadcast,
    now: () => time,
  });
  const app = express();
  app.use(consent.guard);
  consent.registerRoutes(app, express);
  app.get('/api/openchamber-account/status', (_req, res) => res.json({ available: false, reason: 'not_launched' }));
  const hubWith = async (authMethod) => (await clients.createClient({ label: 'Studio laptop', clientKind: 'hub', dedupeKey: `hub:${HUB}`, authMethod })).token;
  const paired = async () => {
    const session = await pairing.createPairingSession({ allowedClientKinds: ['hub'] });
    return (await pairing.redeemPairingSession({ pairingId: session.pairing.id, secret: session.pairing.secret, clientKind: 'hub', hubServerId: HUB, clientLabel: 'Studio laptop' })).token;
  };
  const as = (token) => (method, route) => request(app)[method](route).set('authorization', `Bearer ${token}`);
  const person = (method, route) => request(app)[method](route);
  return { app, broadcast, hubWith, paired, as, person, advance: (ms) => { time += ms; } };
};

const askRoute = '/api/openchamber/node/account-consent/request';
const listRoute = '/api/openchamber/node/account-consent';

describe('account consent on the receiving machine', () => {
  it('lets a hub let in by a pairing link made here or by the UI password reach the account routes with nothing asked', async () => {
    const machine = await makeMachine();
    for (const admit of [machine.paired, () => machine.hubWith('password'), () => machine.hubWith('desktop')]) {
      const hub = machine.as(await admit());
      expect((await hub('get', '/api/openchamber-account/status')).status).toBe(200);
      expect((await hub('post', askRoute).send({ email: 'me@example.com' })).body.consent).toEqual({ state: 'not-needed', expiresAt: null });
    }
    expect(machine.broadcast).not.toHaveBeenCalled();
    expect((await machine.person('get', listRoute)).body.requests).toEqual([]);
  });

  it('refuses the account routes to a hub added by address alone until a person here allows it', async () => {
    const machine = await makeMachine();
    for (const authMethod of ['open', null]) {
      const hub = machine.as(await machine.hubWith(authMethod));
      const refused = await hub('get', '/api/openchamber-account/status');
      expect({ status: refused.status, code: refused.body.code }).toEqual({ status: 403, code: 'consent_required' });
      expect((await hub('get', '/API/OpenChamber-Account/status')).status).toBe(403);
    }
    const hub = machine.as(await machine.hubWith('open'));
    expect((await hub('post', askRoute).send({ email: 'me@example.com' })).body.consent.state).toBe('pending');
    expect(machine.broadcast).toHaveBeenCalledWith({ type: 'openchamber:account-consent.changed', properties: {} });
    const [asked] = (await machine.person('get', listRoute)).body.requests;
    expect(asked).toMatchObject({ hub: 'Studio laptop', email: 'me@example.com' });

    expect((await hub('get', listRoute)).status).toBe(403);
    expect((await hub('post', `${listRoute}/${asked.id}`).send({ allow: true })).status).toBe(403);
    expect((await hub('get', '/api/openchamber-account/status')).status).toBe(403);

    expect((await machine.person('post', `${listRoute}/${asked.id}`).send({ allow: true })).body).toEqual({ ok: true });
    expect((await hub('get', askRoute)).body.consent.state).toBe('allowed');
    expect((await hub('get', '/api/openchamber-account/status')).status).toBe(200);
    expect((await machine.person('get', listRoute)).body.requests).toEqual([]);
  });

  it('keeps refusing after Decline, and a new request asks again', async () => {
    const machine = await makeMachine();
    const hub = machine.as(await machine.hubWith('open'));
    await hub('post', askRoute).send({ email: null });
    const [asked] = (await machine.person('get', listRoute)).body.requests;
    await machine.person('post', `${listRoute}/${asked.id}`).send({ allow: false });
    expect((await hub('get', askRoute)).body.consent.state).toBe('declined');
    expect((await hub('get', '/api/openchamber-account/status')).status).toBe(403);
    expect((await hub('post', askRoute).send({})).body.consent.state).toBe('pending');
    expect((await machine.person('get', listRoute)).body.requests).toHaveLength(1);
  });

  it('ends a request nobody answered within 10 minutes, and takes no late answer', async () => {
    const machine = await makeMachine();
    const hub = machine.as(await machine.hubWith('open'));
    await hub('post', askRoute).send({});
    const [asked] = (await machine.person('get', listRoute)).body.requests;
    machine.advance(ACCOUNT_CONSENT_MS);
    expect((await hub('get', askRoute)).body.consent.state).toBe('expired');
    expect((await machine.person('get', listRoute)).body.requests).toEqual([]);
    expect((await machine.person('post', `${listRoute}/${asked.id}`).send({ allow: true })).status).toBe(404);
    expect((await hub('get', '/api/openchamber-account/status')).status).toBe(403);
  });

  it('takes the request back when the hub cancels', async () => {
    const machine = await makeMachine();
    const hub = machine.as(await machine.hubWith('open'));
    await hub('post', askRoute).send({});
    await hub('delete', askRoute);
    expect((await machine.person('get', listRoute)).body.requests).toEqual([]);
    expect((await hub('get', askRoute)).body.consent).toBeNull();
  });
});

describe('the hub waits for the machine to answer before setting it up', () => {
  const provision = (machine, token, onWait) => {
    const hub = machine.as(token);
    const steps = [];
    const run = provisionWithAccount({
      call: async (method, route, body) => {
        const answer = await hub(method.toLowerCase(), route).send(body ?? {});
        return { status: answer.status, body: answer.body };
      },
      consent: { email: 'me@example.com' },
      onProgress: (progress) => steps.push(progress.step),
      sleep: async () => { await onWait(); },
      pollMs: 0,
    });
    return { run, steps };
  };

  const answerFirst = (machine, allow) => async () => {
    const [asked] = (await machine.person('get', listRoute)).body.requests;
    if (asked) await machine.person('post', `${listRoute}/${asked.id}`).send({ allow });
  };

  it('goes on to sign-in once the person allows it there', async () => {
    const machine = await makeMachine();
    const { run, steps } = provision(machine, await machine.hubWith('open'), answerFirst(machine, true));
    await expect(run).rejects.toMatchObject({ code: 'accounts_unavailable' });
    expect(steps).toEqual(['consent', 'consented']);
  });

  it('ends with consent_declined when the person declines there', async () => {
    const machine = await makeMachine();
    const { run } = provision(machine, await machine.hubWith('open'), answerFirst(machine, false));
    await expect(run).rejects.toMatchObject({ code: 'consent_declined' });
  });

  it('ends with consent_timeout when nobody answers within 10 minutes', async () => {
    const machine = await makeMachine();
    const { run } = provision(machine, await machine.hubWith('open'), async () => { machine.advance(ACCOUNT_CONSENT_MS); });
    await expect(run).rejects.toMatchObject({ code: 'consent_timeout' });
  });

  it('asks nothing of a machine it was paired with', async () => {
    const machine = await makeMachine();
    const { run, steps } = provision(machine, await machine.paired(), async () => { throw new Error('should not wait'); });
    await expect(run).rejects.toMatchObject({ code: 'accounts_unavailable' });
    expect(steps).toEqual([]);
  });
});
