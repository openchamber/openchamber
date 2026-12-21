import { describe, expect, test } from 'bun:test';
import type { Message, Part } from '@/lib/opencode/model';
import type { State } from './types';

import { EMPTY_USER_MESSAGE_HISTORY_SNAPSHOT, buildUserMessageHistorySnapshot } from './user-message-history';

const message = (id: string, role: 'user' | 'assistant', created = 1): Message => ({
  id,
  role,
  sessionID: 'ses_1',
  time: { created },
} as Message);

const textPart = (id: string, text: string): Part => ({
  id,
  type: 'text',
  text,
} as Part);

const shellMessage = (id: string, command: string, created = 1): Message => ({
  id,
  role: 'shell',
  sessionID: 'ses_1',
  shellID: `sh_${id}`,
  command,
  status: 'exited',
  time: { created },
});

const state = (partial: Partial<State>): Pick<State, 'session' | 'message' | 'part'> => ({
  session: [],
  message: {},
  part: {},
  ...partial,
});

describe('buildUserMessageHistorySnapshot', () => {
  test('recalls a page from the transcript without copying its synthetic document', () => {
    const page = { kind: 'shared-page', receivedId: 'rp_1', host: 'relay.test', title: 'Plan', marker: '[Page aaaa1234]', opened: true };
    const snapshot = buildUserMessageHistorySnapshot(state({
      message: { ses_1: [
        { id: 'p1', sessionID: 'ses_1', role: 'synthetic', time: { created: 0 }, text: 'private document', metadata: { openchamberContext: page } },
        message('user_1', 'user'),
      ] },
      part: { user_1: [textPart('p2', 'Read [Page aaaa1234]')] },
    }), 'ses_1');
    expect(snapshot.history).toEqual([{
      text: 'Read https://relay.test/p/rp_1', createdAt: 1,
      pages: [{ receivedId: 'rp_1', host: 'relay.test', title: 'Plan' }],
    }]);
  });

  test('returns a shared empty snapshot without a session id', () => {
    expect(buildUserMessageHistorySnapshot(state({}), '')).toBe(EMPTY_USER_MESSAGE_HISTORY_SNAPSHOT);
  });

  test('lists user prompts oldest first with their creation time', () => {
    const first = message('user_1', 'user', 10);
    const second = message('user_2', 'user', 20);
    const snapshot = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [first, message('assistant_1', 'assistant', 15), second] },
        part: { user_1: [textPart('p1', 'first')], user_2: [textPart('p2', 'second')] },
      }),
      'ses_1',
    );

    expect(snapshot.history).toEqual([
      { text: 'first', createdAt: 10 },
      { text: 'second', createdAt: 20 },
    ]);
  });

  test('leaves prompts another session sent out of the recall history', () => {
    const typed = message('user_1', 'user', 10);
    // SAFETY: a user message with the metadata OpenChamber's server adds to a session.send delivery; Message's SDK type does not declare metadata.
    const delivered = { ...message('user_2', 'user', 20), metadata: { openchamber: { promptedBy: { sessionID: 'ses_lead', title: 'Lead' } } } } as Message;
    const snapshot = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [typed, delivered] },
        part: { user_1: [textPart('p1', 'typed by me')], user_2: [textPart('p2', 'Landed: patch on main')] },
      }),
      'ses_1',
    );

    expect(snapshot.history).toEqual([{ text: 'typed by me', createdAt: 10 }]);
  });

  test('keeps history stable when assistant parts change', () => {
    const user = message('user_1', 'user');
    const assistant = message('assistant_1', 'assistant');
    const userParts = [textPart('part_user', 'hello')];
    const first = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [user, assistant] },
        part: { user_1: userParts, assistant_1: [textPart('part_a', 'stream')] },
      }),
      'ses_1',
    );

    const second = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [user, assistant] },
        part: { user_1: userParts, assistant_1: [textPart('part_a2', 'streaming')] },
      }),
      'ses_1',
      first,
    );

    expect(second).toBe(first);
    expect(second.history.map((prompt) => prompt.text)).toEqual(['hello']);
  });

  test('updates history when a user part changes', () => {
    const user = message('user_1', 'user');
    const first = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [user] },
        part: { user_1: [textPart('part_user', 'hello')] },
      }),
      'ses_1',
    );

    const second = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [user] },
        part: { user_1: [textPart('part_user_updated', 'updated')] },
      }),
      'ses_1',
      first,
    );

    expect(second).not.toBe(first);
    expect(second.history.map((prompt) => prompt.text)).toEqual(['updated']);
  });

  test('excludes user messages hidden by session revert state', () => {
    const beforeRevert = message('msg_ffffffffffffBefore', 'user');
    const reverted = message('msg_000000000000Reverted', 'user');

    const snapshot = buildUserMessageHistorySnapshot(
      state({
        session: [{ id: 'ses_1', revert: { messageID: reverted.id } } as State['session'][number]],
        message: { ses_1: [beforeRevert, reverted] },
        part: {
          [beforeRevert.id]: [textPart('part_user_1', 'kept')],
          [reverted.id]: [textPart('part_user_2', 'reverted')],
        },
      }),
      'ses_1',
    );

    expect(snapshot.history.map((prompt) => prompt.text)).toEqual(['kept']);
  });

  test('keeps shell commands out of the prompt history', () => {
    const user = message('user_1', 'user', 10);
    const snapshot = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [user, shellMessage('shell_1', 'ls -la', 20)] },
        part: { user_1: [textPart('part_user', 'prompt')] },
      }),
      'ses_1',
    );

    expect(snapshot.history.map((prompt) => prompt.text)).toEqual(['prompt']);
    expect(snapshot.commands).toEqual([{ text: 'ls -la', createdAt: 20 }]);
  });

  test('lets a new shell command through after a user-only snapshot and keeps the prompt list', () => {
    const user = message('user_1', 'user', 10);
    const part = { user_1: [textPart('part_user', 'prompt')] };
    const first = buildUserMessageHistorySnapshot(
      state({ message: { ses_1: [user] }, part }),
      'ses_1',
    );

    const second = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [user, shellMessage('shell_1', 'pwd', 20)] },
        part,
      }),
      'ses_1',
      first,
    );

    expect(second).not.toBe(first);
    expect(second.commands.map((command) => command.text)).toEqual(['pwd']);
    expect(second.history).toBe(first.history);
  });

  test('keeps the command list when only a prompt arrives', () => {
    const shell = shellMessage('shell_1', 'pwd', 10);
    const first = buildUserMessageHistorySnapshot(state({ message: { ses_1: [shell] } }), 'ses_1');
    const user = message('user_1', 'user', 20);

    const second = buildUserMessageHistorySnapshot(
      state({
        message: { ses_1: [shell, user] },
        part: { user_1: [textPart('part_user', 'prompt')] },
      }),
      'ses_1',
      first,
    );

    expect(second.history.map((prompt) => prompt.text)).toEqual(['prompt']);
    expect(second.commands).toBe(first.commands);
  });
});
