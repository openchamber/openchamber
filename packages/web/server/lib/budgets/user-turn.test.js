import { expect, it } from 'vitest';
import { GOAL_CONTINUATION } from '../session-goal/continuation.js';
import { readUserTurn } from './user-turn.js';

const agent = { type: 'user', metadata: { openchamber: { promptedBy: { sessionID: 'ses_lead' } } } };
const user = { type: 'user' };
const idle = { type: 'idle' };
const reply = { type: 'assistant' };
const goal = { type: 'user', metadata: GOAL_CONTINUATION };
const starts = (id) => ({ type: 'assistant', content: [{ type: 'tool', state: { metadata: { id } } }] });
const woken = { type: 'synthetic', metadata: { source: 'shell', jobID: 'job_1' } };
const helped = { type: 'synthetic', metadata: { source: 'subagent', childID: 'ses_helper' } };
const reported = { type: 'synthetic', metadata: { source: 'openchamber-session', sessionID: 'ses_nested' } };

const read = (newestFirst, work, size = 2) => readUserTurn({ message: { list: async ({ cursor }) => {
  const at = Number(cursor ?? 0);
  const next = at + size < newestFirst.length ? String(at + size) : null;
  return { data: newestFirst.slice(at, at + size), cursor: { next } };
} } }, 'ses_child', work);

it.each([
  ['a prompt of an agent', [reply, agent, idle, user], false],
  ['a prompt of the user', [reply, reply, reply, user, idle, agent], true],
  ['a message of the user inside the turn of an agent', [reply, user, reply, agent], true],
  ['a turn woken by a job the user started', [reply, woken, idle, starts('job_1'), user, idle, agent], true],
  ['a turn woken by a job an agent started', [reply, woken, idle, starts('job_1'), agent, idle, user], false],
  ['a job of an agent that ends after a question of the user', [reply, woken, idle, reply, user, idle, starts('job_1'), agent], false],
  ['a job of the user that ends after a prompt of an agent', [reply, helped, idle, reply, agent, idle, starts('ses_helper'), user], true],
  ['a session of an agent that reports after a question of the user', [reply, reported, idle, reply, user, idle, starts('ses_nested'), agent], false],
  ['a goal that goes on by itself', [reply, goal, idle, reply, agent], false],
  ['a message of the user inside a goal', [reply, user, reply, goal, idle, agent], true],
  ['an empty session', [], false],
])('reads who started the turn: %s', async (_name, messages, expected) => {
  expect(await read(messages)).toBe(expected);
});

it('reads who started a job that still runs after its turn', async () => {
  const messages = [idle, reply, user, idle, starts('job_1'), agent, idle, starts('job_2'), user];
  expect(await read(messages, 'job_1')).toBe(false);
  expect(await read(messages, 'job_2')).toBe(true);
});
