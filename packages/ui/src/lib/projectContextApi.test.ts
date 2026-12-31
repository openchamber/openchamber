import { describe, expect, mock, test } from 'bun:test';

const reply = { status: 201, body: '' };
let requests = 0;
mock.module('./runtime-fetch', () => ({
  runtimeFetch: async () => {
    requests += 1;
    return new Response(reply.body, { status: reply.status });
  },
}));

const { createProjectNote, createProjectPlan, writeProjectTodo } = await import('./projectContextApi');

const PROJECT = { id: 'ignored', path: '/repo' };
const plan = { id: 'p', file: 'p.md', title: 'P', createdAt: 1, pinned: false, source: 'personal' as const };
const note = { id: 'n', body: 'N', createdAt: 1, updatedAt: 1, source: 'manual' as const, pinned: false };
const answer = (status: number, body: unknown) => { requests = 0; reply.status = status; reply.body = JSON.stringify(body); };

describe('creating an entry', () => {
  test('returns the project list the server sent', async () => {
    answer(201, { plan, context: { notes: [note], todos: [], plans: [plan] } });
    expect((await createProjectPlan(PROJECT, { title: 'P', body: '' })).context?.notes).toEqual([note]);
  });

  test('accepts a confirmation that holds only the new entry', async () => {
    answer(201, { plan });
    expect(await createProjectPlan(PROJECT, { title: 'P', body: '' })).toEqual({ plan, context: null });
    answer(201, { note });
    expect(await createProjectNote(PROJECT, { body: 'N' })).toEqual({ note, context: null });
    answer(201, null);
    expect(await writeProjectTodo(PROJECT, { kind: 'create', id: 't', text: 'T' })).toBeNull();
  });

  test('does not repeat a request with an unknown result', async () => {
    answer(503, { error: 'Server stopping' });
    await expect(createProjectPlan(PROJECT, { title: 'P', body: '' })).rejects.toThrow('Server stopping');
    expect(requests).toBe(1);
  });
});
