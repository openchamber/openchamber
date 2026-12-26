import { expect, it } from 'bun:test';
import { createSessionAnswer } from './session-answer.js';

const client = { id: 'device-1' };
const clientAuthController = { createClient: async () => ({ token: 'client-token', client, replacedClientIds: [] }) };

it('names the server in the answer that carries the token, for a password and a passkey', async () => {
  const answer = createSessionAnswer({ clientAuthController, getServerId: async () => ' server-1 ' });
  for (const method of ['password', 'passkey']) {
    expect(await answer({ issueClientToken: true }, 1000, method)).toEqual({ authenticated: true, clientToken: 'client-token', client, serverId: 'server-1' });
  }
  expect(await answer({}, 1000, 'password')).toEqual({ authenticated: true });
});

it('still signs in while the server does not know its own id', async () => {
  for (const getServerId of [async () => null, async () => { throw new Error('not ready'); }]) {
    const answer = createSessionAnswer({ clientAuthController, getServerId });
    expect(await answer({ issueClientToken: true }, 1000, 'password')).toEqual({ authenticated: true, clientToken: 'client-token', client });
  }
});
