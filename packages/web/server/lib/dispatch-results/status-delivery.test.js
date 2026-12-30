import { expect, it } from 'vitest';
import { createStatusDelivery } from './status-delivery.js';

it.each(['ended', 'nothing-runs'])('counts a delivered %s check-in as the reminder to report across restart', async reason => {
  const sent = [];
  const entry = {
    id: 'dispatch', parentSessionId: 'ses_owner', sessionId: 'ses_child', afterIdleId: 'idle_wait',
    waiting: { since: 100, at: 100, waitingFor: 'build', summary: 'Building', checkIns: 0 },
  };
  if (reason === 'ended') entry.waiting.on = [{ kind: 'shell', id: 'sh_build', label: 'build' }];
  const delivery = () => createStatusDelivery({
    now: () => 200, waitGraceMs: 0, waitCheckMs: 10, nothingRunsSince: new Map(),
    readOwnWork: async () => ({ items: [], jobs: [], running: [] }), readInbox: async () => [],
    isCurrent: () => true, persist: async () => {}, createMessageId: () => `msg_reminder${sent.length}`,
    postToChild: async (_, message) => { sent.push(message.metadata.reason); },
  });
  const child = { active: new Set(), report: null, records: [], newestIdleId: 'idle_wait' };
  await delivery().decide(entry, child, []);
  expect(sent).toEqual([reason]);
  const recovered = structuredClone(entry);
  const turn = { idleId: 'idle_reply', outcome: { state: 'completed', text: 'I checked the output.' } };
  const result = await delivery().decide(recovered, { ...child, newestIdleId: turn.idleId }, [turn]);
  expect(sent).toEqual([reason]);
  expect(result).toBe('legacy');
  expect(recovered.unreported).toBe(true);
});
