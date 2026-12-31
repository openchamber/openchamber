import assert from 'node:assert/strict';
import { test } from 'node:test';
import { LEAD_POLICY_HOOK, leadDenied, leadPermissions, leadRefusal, metadataRefusal, preserveControl } from './lead-policy.js';

const lead = { metadata: { openchamber: { lead: { at: 42 } } }, permissions: [] };

test('the catalog hides direct dispatch only for current root leads', () => {
  const child = { ...lead, parentID: 'ses_parent' };
  assert.equal(leadPermissions(child), child.permissions);
  assert.deepEqual(leadPermissions(lead).map(rule => rule.action), ['opencode_session_create', 'opencode_session_fork']);
  assert.equal(lead.permissions.length, 0);
  for (const action of ['opencode_session_create', 'opencode_session_fork', 'opencode_api']) {
    assert.equal(leadDenied(child, action, ['POST /api/session']), false);
    assert.equal(leadDenied(lead, action, ['POST /api/session']), true);
  }
  assert.equal(leadDenied(lead, 'opencode_api', ['GET /api/session', 'POST /api/session/ses_1/prompt']), false);
});

test('projection uses the role at write time and does not copy it to a new session', () => {
  const metadata = { custom: 3, ...lead.metadata };
  const current = { openchamber: { poolId: 'squad_1' }, stale: true };
  assert.deepEqual(preserveControl(metadata, current), { custom: 3, openchamber: current.openchamber });
  assert.deepEqual(preserveControl(metadata, {}), { custom: 3 });
  assert.deepEqual(preserveControl(metadata), { custom: 3 });
  assert.equal(metadata.openchamber.lead.at, 42);
});

test('external plugin protects metadata without a server guard and reads the role for every call', async () => {
  type Evaluation = {
    action: string; sessionID: string; resources: string[]; effect: string; message?: string;
    metadata: { input: { body?: string }; openchamberServerGuard: boolean };
  };
  let evaluate: (event: Evaluation) => Promise<void>;
  let current: Parameters<typeof leadPermissions>[0] = {};
  const setup = new Function('ctx', `return (async () => {${LEAD_POLICY_HOOK}})()`);
  await setup({
    session: {
      get: async ({ sessionID }: { sessionID: string }) => {
        if (sessionID === 'missing') throw new Error('offline');
        return { data: sessionID === 'owned' ? lead : current };
      },
      hook: () => {},
    },
    permission: { hook: (name: string, fn: typeof evaluate) => {
      assert.equal(name, 'evaluate');
      evaluate = fn;
    } },
  });
  const check = async (resource: string, body?: string, guard = false) => {
    const event: Evaluation = { action: 'opencode_api', sessionID: 'caller', resources: [resource],
      effect: 'allow', metadata: { input: body === undefined ? {} : { body }, openchamberServerGuard: guard } };
    await evaluate(event);
    return event.message ?? event.effect;
  };
  assert.equal(await check('POST /api/session'), 'allow');
  assert.equal(await check('POST /api/session/owned/fork'), metadataRefusal);
  assert.equal(await check('POST /api/session', '{"parentID":"owned"}'), metadataRefusal);
  assert.equal(await check('POST /api/session', JSON.stringify(lead)), metadataRefusal);
  assert.equal(await check('PATCH /api/session/owned', '{"metadata":{}}'), metadataRefusal);
  assert.equal(await check('PATCH /api/session/owned', '<120 bytes>'), metadataRefusal);
  assert.equal(await check('PATCH /api/session/owned', '<120 bytes>', true), 'allow');
  assert.equal(await check('PATCH /api/session/owned', JSON.stringify(lead)), 'allow');
  assert.equal(await check('POST /api/session/missing/fork'), metadataRefusal);
  current = lead;
  assert.equal(await check('POST /api/session', '{}', true), leadRefusal);
  current = { ...lead, parentID: 'ses_parent' };
  assert.equal(await check('POST /api/session'), 'allow');
});
