import { describe, expect, it } from 'vitest';
import { agentCompaction } from './agent-compaction.mjs';

const context = (openchamber, limit) => ({ session: { metadata: { openchamber } }, model: { limit } });
const settings = { auto: true, buffer: undefined };

describe('compaction of agent sessions', () => {
  it.each([[{ kind: 'operator-child' }], [{ poolId: 'p', kind: 'workflow-agent' }], [{ lead: { at: 1 } }]])('compacts %j at 160k tokens', (openchamber) => {
    expect(agentCompaction(settings, context(openchamber, { context: 1_000_000 }))).toEqual({ auto: true, buffer: 840_000 });
    expect(agentCompaction(settings, context(openchamber, { context: 400_000, input: 272_000 })).buffer).toBe(112_000);
  });

  it('leaves the user\'s own chats, small windows and a configured buffer alone', () => {
    expect(agentCompaction(settings, context({ work: {} }, { context: 1_000_000 }))).toBe(settings);
    expect(agentCompaction(settings, { session: {}, model: { limit: { context: 1_000_000 } } })).toBe(settings);
    expect(agentCompaction(settings, context({ lead: { at: 1 } }, { context: 128_000 }))).toBe(settings);
    const configured = { auto: true, buffer: 5 };
    expect(agentCompaction(configured, context({ lead: { at: 1 } }, { context: 1_000_000 }))).toBe(configured);
  });
});
