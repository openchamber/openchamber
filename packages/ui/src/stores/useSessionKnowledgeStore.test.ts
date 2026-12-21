import { afterEach, beforeEach, expect, spyOn, test } from 'bun:test';

import type { SessionKnowledgeSummary } from '@/lib/sessionKnowledgeApi';
import { loadSessionKnowledge, resetSessionKnowledge, sessionKnowledgeKey, useSessionKnowledgeStore } from './useSessionKnowledgeStore';

const directory = '/repo';
const sessionId = 'ses_1';
const memory = { global: 0, project: 0 };
const personal = { id: 'personal', title: 'Personal plan' };
const shared = { id: 'shared:team.md', title: 'Team plan' };

let answer: SessionKnowledgeSummary;
let request: ReturnType<typeof spyOn<typeof globalThis, 'fetch'>>;

const entry = () => useSessionKnowledgeStore.getState().entries[sessionKnowledgeKey(directory, sessionId)];
const planIds = () => entry()?.summary?.plans.map((plan) => plan.id);

beforeEach(() => {
  resetSessionKnowledge();
  request = spyOn(globalThis, 'fetch').mockImplementation(async () => Response.json(answer));
});

afterEach(() => {
  request.mockRestore();
  resetSessionKnowledge();
});

test('shared plans that cannot be read keep their last known pins while the rest updates, until they can be read again', async () => {
  answer = { notes: [{ id: 'old', body: 'Old note' }], plans: [personal, shared], memory };
  await loadSessionKnowledge(directory, sessionId);

  answer = { notes: [{ id: 'new', body: 'New note' }], plans: [], unreadablePlans: [shared.id], memory };
  await loadSessionKnowledge(directory, sessionId, { force: true });
  expect(entry()?.summary?.notes.map((note) => note.id)).toEqual(['new']);
  expect(entry()?.summary?.plans).toEqual([shared]);
  expect(entry()?.pinned).toEqual({ notes: ['new'], plans: [shared.id] });

  // An ordinary read asks the server again: a partial answer is not reused for a minute.
  answer = { notes: [{ id: 'new', body: 'New note' }], plans: [{ ...shared, title: 'Renamed plan' }], memory };
  await loadSessionKnowledge(directory, sessionId);
  expect(entry()?.summary?.plans).toEqual([{ ...shared, title: 'Renamed plan' }]);
  expect(entry()?.status).toBe('ready');

  answer = { notes: [], plans: [], memory };
  await loadSessionKnowledge(directory, sessionId, { force: true });
  expect(planIds()).toEqual([]);
});

test('a shared plan never read before stays pinned without a title to show', async () => {
  answer = { notes: [], plans: [personal], unreadablePlans: [shared.id], memory };
  await loadSessionKnowledge(directory, sessionId);

  expect(planIds()).toEqual([personal.id]);
  expect(entry()?.pinned?.plans).toEqual([personal.id, shared.id]);
});
