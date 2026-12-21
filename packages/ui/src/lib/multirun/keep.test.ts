import { describe, expect, test } from 'bun:test';
import type { Session } from '@/lib/opencode/model';
import { worktreeHasOtherActiveChat } from './keep';

const chat = (id: string, directory: string, extra: Partial<Session> = {}): Session => ({
  id, projectID: 'p', directory, title: id,
  cost: 0, tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
  time: { created: 1, updated: 1 },
  ...extra,
});

const archived = { time: { created: 1, updated: 1, archived: 5 } };
const member = chat('ses_b', '/wt/run-b', archived);
const othersIn = (...sessions: Session[]) => worktreeHasOtherActiveChat([member, ...sessions], '/wt/run-b', 'ses_b');

describe('Keep on a parallel run, before removing the other worktree', () => {
  test('finds no other chat when only the member worked there', () => {
    expect(othersIn()).toBe(false);
  });

  test('finds a chat at the worktree root', () => {
    expect(othersIn(chat('ses_root', '/wt/run-b'))).toBe(true);
  });

  test('finds a chat in a folder of the worktree', () => {
    expect(othersIn(chat('ses_src', '/wt/run-b/src'))).toBe(true);
  });

  test('ignores an archived chat and its subagents', () => {
    expect(othersIn(
      chat('ses_old', '/wt/run-b/src', archived),
      chat('ses_old_child', '/wt/run-b/src', { parentID: 'ses_old' }),
    )).toBe(false);
  });

  test("ignores the member's own subagents, which archiving leaves unarchived", () => {
    expect(othersIn(
      chat('ses_child', '/wt/run-b', { parentID: 'ses_b' }),
      chat('ses_grandchild', '/wt/run-b', { parentID: 'ses_child' }),
    )).toBe(false);
  });

  test('ignores a chat in a sibling folder that only shares the name prefix', () => {
    expect(othersIn(chat('ses_sibling', '/wt/run-b-2'))).toBe(false);
  });
});
