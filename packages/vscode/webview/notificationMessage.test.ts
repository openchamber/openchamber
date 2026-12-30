import { describe, expect, test } from 'bun:test';
import type { AssistantFinish, Message, Part, Session } from '@openchamber/ui/lib/opencode/model';
import type { MessagePageItem } from '@openchamber/ui/lib/opencode/messagePaging';
import type { SyncEvent } from '@openchamber/ui/lib/opencode/events';
import type { FindPageItem } from './notificationMessage';

// See issue #4816: an explicit message id can age past the newest page, and a
// single newest-first page is not the whole history.

const text = (messageID: string, value: string): Part => ({ id: `${messageID}_text`, sessionID: 'ses_1', messageID, type: 'text', text: value });
const assistant = (id: string, value: string, finish?: AssistantFinish): MessagePageItem => {
  const info: Message = { id, sessionID: 'ses_1', role: 'assistant', agent: 'build', providerID: 'p', modelID: 'm', time: { created: 1 } };
  if (finish) info.finish = finish;
  return { info, parts: [text(id, value)] };
};
const user = (id: string): MessagePageItem => ({
  info: { id, sessionID: 'ses_1', role: 'user', time: { created: 1 } },
  parts: [],
});

type Reader = { find: FindPageItem; calls: number[] };

/** A reader over fixed pages; the walk applies `matches` across all of them. */
const readerOver = (pages: MessagePageItem[][]): Reader => {
  const calls: number[] = [];
  const find: FindPageItem = async (_sessionId, matches, options) => {
    // `options.limit` marks the newest-first path; a walk passes no limit.
    calls.push(options?.limit ?? 0);
    for (const page of pages) {
      const found = page.find(matches);
      if (found) return found;
    }
    return null;
  };
  return { find, calls };
};

const stepFailed = (messageID: string): SyncEvent => ({
  type: 'message.patched',
  properties: { sessionID: 'ses_1', messageID, patch: { time: { completed: 5 }, finish: 'error', error: { type: 'api', message: 'overloaded' }, retry: null } },
});
const retryScheduled = (messageID: string): SyncEvent => ({
  type: 'message.patched',
  properties: { sessionID: 'ses_1', messageID, patch: { retry: { attempt: 1, at: 6, error: { type: 'api', message: 'overloaded' } } } },
});
const stepEnded = (messageID: string, finish: AssistantFinish = 'stop'): SyncEvent => ({
  type: 'message.patched',
  properties: { sessionID: 'ses_1', messageID, patch: { time: { completed: 5 }, finish, retry: null } },
});
const stepStarted = (id: string): SyncEvent => ({
  type: 'message.updated',
  properties: { info: { id, sessionID: 'ses_1', role: 'assistant', agent: 'build', providerID: 'p', modelID: 'm', time: { created: 6 } } },
});
const idle = (outcome: 'succeeded' | 'interrupted'): SyncEvent => ({ type: 'session.idle', properties: { sessionID: 'ses_1', outcome } });
const sessionError: SyncEvent = { type: 'session.error', properties: { sessionID: 'ses_1', error: { type: 'api', message: 'overloaded' } } };
const turnStarted: SyncEvent = { type: 'session.status', properties: { sessionID: 'ses_1', status: { type: 'busy' }, turnStart: { at: 7, source: 'live' } } };

describe('createTurnReplyTracker', () => {
  test('the error of a turn names the reply whose step failed', async () => {
    const { createTurnReplyTracker } = await import('./notificationMessage');
    const tracker = createTurnReplyTracker();
    expect(tracker.observe(stepFailed('a_fail'))).toBeUndefined();
    expect(tracker.observe(sessionError)).toBe('a_fail');
  });

  test('an error with no failed step in its turn names no reply', async () => {
    const { createTurnReplyTracker } = await import('./notificationMessage');
    const tracker = createTurnReplyTracker();
    expect(tracker.observe(sessionError)).toBeUndefined();

    tracker.observe(stepFailed('a_old'));
    tracker.observe(turnStarted);
    expect(tracker.observe(sessionError)).toBeUndefined();
  });

  test('a completed turn names its last finished step, never an earlier turn or an interrupted one', async () => {
    const { createTurnReplyTracker } = await import('./notificationMessage');
    const tracker = createTurnReplyTracker();
    tracker.observe(stepEnded('a_first'));
    expect(tracker.observe(idle('succeeded'))).toBe('a_first');

    // The next turn is stopped before any step finishes: no reply belongs to it.
    tracker.observe(turnStarted);
    expect(tracker.observe(idle('interrupted'))).toBeUndefined();

    // A stopped turn whose step had finished still names nothing.
    tracker.observe(turnStarted);
    tracker.observe(stepEnded('a_partial'));
    expect(tracker.observe(idle('interrupted'))).toBeUndefined();

    // A turn whose first step has not finished yet names nothing either.
    tracker.observe(turnStarted);
    tracker.observe(stepEnded('a_tool', 'tool-calls'));
    tracker.observe(stepStarted('a_next'));
    expect(tracker.observe(idle('succeeded'))).toBeUndefined();
  });

  test('a failed step is not named by a completion, and a finished step is not named by an error', async () => {
    const { createTurnReplyTracker } = await import('./notificationMessage');
    const tracker = createTurnReplyTracker();
    tracker.observe(stepFailed('a_fail'));
    expect(tracker.observe(idle('succeeded'))).toBeUndefined();
    tracker.observe(stepEnded('a_ok'));
    expect(tracker.observe(sessionError)).toBeUndefined();
  });

  test('a failure that was retried is not the one the error announces', async () => {
    const { createTurnReplyTracker } = await import('./notificationMessage');
    const tracker = createTurnReplyTracker();
    tracker.observe(stepFailed('a_fail'));
    tracker.observe(retryScheduled('a_fail'));
    expect(tracker.observe(sessionError)).toBeUndefined();
  });
});

describe('terminalNotificationOf', () => {
  test('step and retry patches never raise a terminal notification', async () => {
    const { terminalNotificationOf } = await import('./notificationMessage');
    const none = { isCompletion: false, isError: false };
    expect(terminalNotificationOf(stepFailed('a_fail'))).toEqual(none);
    expect(terminalNotificationOf(retryScheduled('a_fail'))).toEqual(none);
    expect(terminalNotificationOf(sessionError)).toEqual({ isCompletion: false, isError: true });
    expect(terminalNotificationOf({ type: 'session.idle', properties: { sessionID: 'ses_1' } })).toEqual({ isCompletion: true, isError: false });
    expect(terminalNotificationOf(idle('succeeded'))).toEqual({ isCompletion: true, isError: false });
    expect(terminalNotificationOf(idle('interrupted'))).toEqual(none);
  });
});

describe('resolveReplyTarget', () => {
  const chat: Session = {
    id: 'ses_1',
    projectID: 'prj_1',
    directory: '/repo',
    title: 'Chat',
    cost: 0,
    tokens: { input: 0, output: 0, reasoning: 0, cache: { read: 0, write: 0 } },
    time: { created: 1, updated: 1 },
  };
  const btw: Session = { ...chat, metadata: { openchamber: { kind: 'btw', originalSessionID: 'ses_parent' } } };

  test('a /btw reply names no message, so the tap keeps its parent-and-panel landing', async () => {
    const { resolveReplyTarget } = await import('./notificationMessage');
    expect(await resolveReplyTarget('a_1', async () => chat)).toBe('a_1');
    expect(await resolveReplyTarget('a_1', async () => btw)).toBeUndefined();
  });

  test('an unread session or no known reply keeps the plain session landing', async () => {
    const { resolveReplyTarget } = await import('./notificationMessage');
    expect(await resolveReplyTarget('a_1', async () => { throw new Error('offline'); })).toBeUndefined();
    expect(await resolveReplyTarget(undefined, async () => chat)).toBeUndefined();
  });
});

describe('resolvesNotificationReply', () => {
  test('an error that names no reply keeps the plain session landing', async () => {
    const { resolvesNotificationReply } = await import('./notificationMessage');
    expect(resolvesNotificationReply({ isCompletion: false, isError: true, assistantId: null })).toBe(false);
    expect(resolvesNotificationReply({ isCompletion: false, isError: true, assistantId: 'a_err' })).toBe(true);
    expect(resolvesNotificationReply({ isCompletion: true, isError: false, assistantId: null })).toBe(true);
  });
});

describe('findNotificationReply', () => {
  test('finds an explicit assistant id that is not on the newest page', async () => {
    const { findNotificationReply } = await import('./notificationMessage');
    const { find } = readerOver([[user('u1')], [assistant('a_old', 'Older reply')]]);

    expect(await findNotificationReply(find, 'ses_1', 'a_old')).toEqual({ id: 'a_old', text: 'Older reply' });
  });

  test('without an id, reads the newest finished assistant reply', async () => {
    const { findNotificationReply } = await import('./notificationMessage');
    const { find } = readerOver([[assistant('a_new', 'Newest reply', 'stop')]]);

    expect(await findNotificationReply(find, 'ses_1')).toEqual({ id: 'a_new', text: 'Newest reply' });
  });

  test('finds nothing when the id is absent everywhere', async () => {
    const { findNotificationReply } = await import('./notificationMessage');
    const { find } = readerOver([[user('u1')], [assistant('a1', 'x')]]);

    expect(await findNotificationReply(find, 'ses_1', 'missing')).toBeNull();
  });

  test('finds nothing without a session id', async () => {
    const { findNotificationReply } = await import('./notificationMessage');
    const { find, calls } = readerOver([[assistant('a1', 'x')]]);

    expect(await findNotificationReply(find, '')).toBeNull();
    expect(calls).toHaveLength(0);
  });

  test('a reader failure reads as nothing found, never a throw', async () => {
    const { findNotificationReply } = await import('./notificationMessage');
    const find: FindPageItem = async () => { throw new Error('transport'); };

    expect(await findNotificationReply(find, 'ses_1', 'a1')).toBeNull();
  });
});

// See issue #7651: the preview showed `**/*.ts` as `*/.ts` and `snake_case_name` as `snakecasename`.
describe('notification preview text', () => {
  test('keeps globs and identifiers, drops fenced code and keeps the prose after it', async () => {
    const { prepareNotificationLastMessage } = await import('./notificationMessage');
    const code = 'value_x = load_config(user_id)\n'.repeat(200);
    const reply = `Changed the glob to **/*.ts and renamed snake_case_name in \`config_loader.py\`.\n\n\`\`\`py\n${code}\`\`\`\n\nAll **tests** pass now.`;

    expect(prepareNotificationLastMessage(reply, { maxLastMessageLength: 250 }))
      .toBe('Changed the glob to **/*.ts and renamed snake_case_name in config_loader.py. All tests pass now.');
  });

  test('cuts the plain text to the configured length', async () => {
    const { prepareNotificationLastMessage } = await import('./notificationMessage');

    expect(prepareNotificationLastMessage('**Done** with run_task_x', { maxLastMessageLength: 8 })).toBe('Done wit...');
    expect(prepareNotificationLastMessage('**Done**', { maxLastMessageLength: 0 })).toBe('Done');
  });
});
