import { afterAll, describe, expect, it } from 'bun:test';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { consumeRelayProof, relayProofHeaders } from '../relay/provenance.js';
import { TERMINAL_WS_PATH } from './terminal-ws-protocol.js';

const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-terminal-upgrade-test-'));
process.env.OPENCHAMBER_DATA_DIR = dataDir;

afterAll(() => {
  fs.rmSync(dataDir, { recursive: true, force: true });
});

const settle = async () => {
  for (let i = 0; i < 10; i += 1) await new Promise((resolve) => setImmediate(resolve));
};

const upgrade = async ({ relay, headers = {} }) => {
  const { createUiAuth } = await import('../ui-auth/ui-auth.js');
  const { createTerminalSocketUpgradeHandler } = await import('./socket-upgrade.js');
  const uiAuthController = createUiAuth({
    clientAuthController: {
      authenticateBearerToken: async (token) => token === 'client-token' ? { ok: true, clientId: 'device-1' } : null,
    },
  });
  const outcome = { accepted: false, rejected: null };
  const handler = createTerminalSocketUpgradeHandler({
    getWebSocketServer: () => ({
      handleUpgrade: () => { outcome.accepted = true; },
      emit: () => {},
    }),
    uiAuthController,
    isRequestOriginAllowed: async () => true,
    rejectWebSocketUpgrade: (_socket, code) => { outcome.rejected = code; },
    logger: { warn: () => {} },
  });
  const req = {
    method: 'GET',
    url: TERMINAL_WS_PATH,
    headers: { upgrade: 'websocket', connection: 'Upgrade', ...headers },
  };
  if (relay) {
    Object.assign(req.headers, relayProofHeaders());
    consumeRelayProof(req);
  }
  handler(req, { destroyed: false, once: () => {}, destroy: () => {} }, Buffer.alloc(0));
  await settle();
  return outcome;
};

describe('terminal websocket upgrade without a UI password', () => {
  it('refuses a relay upgrade with no or an invalid device token', async () => {
    expect(await upgrade({ relay: true })).toEqual({ accepted: false, rejected: 401 });
    expect(await upgrade({ relay: true, headers: { authorization: 'Bearer invalid' } })).toEqual({ accepted: false, rejected: 401 });
    expect(await upgrade({ relay: true, headers: { cookie: 'oc_ui_session=forged' } })).toEqual({ accepted: false, rejected: 401 });
  });

  it('accepts a relay upgrade with a valid device token', async () => {
    expect(await upgrade({ relay: true, headers: { authorization: 'Bearer client-token' } })).toEqual({ accepted: true, rejected: null });
  });

  it('keeps accepting local upgrades', async () => {
    expect(await upgrade({ relay: false })).toEqual({ accepted: true, rejected: null });
  });
});
