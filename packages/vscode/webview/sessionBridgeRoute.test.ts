import { describe, expect, test } from 'bun:test';
import { sessionBridgeRoute } from './sessionBridgeRoute';

describe('sessionBridgeRoute', () => {
  test('sends a conditional delete to the host with the session from the path', async () => {
    expect(await sessionBridgeRoute('/api/openchamber/sessions/ses%2Fa/delete-if-archived', 'POST', async () => ({ archivedBefore: 500, directory: '/repo', sessionId: 'ses_other' })))
      .toEqual({ type: 'api:sessions/delete-if-archived', payload: { archivedBefore: 500, directory: '/repo', sessionId: 'ses/a' } });
    expect(await sessionBridgeRoute('/api/openchamber/sessions/ses_a/delete-if-archived', 'GET', async () => ({}))).toBeNull();
  });

  test('refuses a conditional metadata write without the expected value', async () => {
    expect(await sessionBridgeRoute('/api/openchamber/sessions/ses_a/metadata/compare-and-set', 'POST', async () => ({ patch: {} })))
      .toEqual({ error: 'expected must be an object' });
  });
});
