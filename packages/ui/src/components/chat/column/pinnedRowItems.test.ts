import { describe, expect, test } from 'bun:test';

import { collapsedPinnedRowItem, listPinnedRowItems, pinnedRowAction, type PinnedRowInput } from './pinnedRowItems';

const SESSION = 'ses_here';
const input = (overrides: Partial<PinnedRowInput> = {}): PinnedRowInput => ({
  sessionId: SESSION,
  messageIds: [],
  missingMessageIds: new Set(),
  revertMessageId: null,
  pins: { notes: [], plans: [] },
  notes: [],
  plans: [],
  ...overrides,
});
const keys = (overrides: Partial<PinnedRowInput>) => listPinnedRowItems(input(overrides)).map((item) => item.key);

describe('which pinned notes the row holds', () => {
  const notes = [
    { id: 'hand', body: 'Written by hand', origin: null },
    { id: 'here', body: 'Taken here', origin: { sessionId: SESSION } },
    { id: 'elsewhere', body: 'Taken in another chat', origin: { sessionId: 'ses_other' } },
    { id: 'unreported', body: 'From an older server' },
  ];
  const pins = { notes: notes.map((note) => note.id), plans: [] };

  test('a note written by hand or taken from this chat shows; one from another chat or of unknown origin does not', () => {
    expect(keys({ notes, pins })).toEqual(['note:hand', 'note:here']);
  });

  test('on a draft every note taken from a chat is left out', () => {
    expect(keys({ sessionId: null, notes, pins })).toEqual(['note:hand']);
  });

  test('a note the session holds only as a text copy is left out', () => {
    expect(keys({ notes: [...notes, { id: 'hub:project:copy', body: 'Copied text', origin: null }], pins })).toEqual(['note:hand', 'note:here']);
  });

  test('a session whose notes and plans the row does not show keeps its pinned messages', () => {
    expect(keys({ messageIds: ['msg_1'], notes, plans: [{ id: 'p1', title: 'Plan' }], pins: null })).toEqual(['message:msg_1']);
  });
});

describe('which pinned plans and messages the row holds', () => {
  test('a pinned plan shows once, and a plan that is not pinned by id does not show', () => {
    const plans = [{ id: 'p1', title: 'Pinned and linked' }, { id: 'p1', title: 'Pinned and linked' }, { id: 'p2', title: 'Only linked' }];
    expect(keys({ plans, pins: { notes: [], plans: ['p1'] } })).toEqual(['plan:p1']);
  });

  test('a message the server said is gone leaves, and so does one past a staged revert', () => {
    const messageIds = ['msg_1', 'msg_2', 'msg_3', 'msg_4'];
    expect(keys({ messageIds, missingMessageIds: new Set(['msg_2']), revertMessageId: 'msg_4' })).toEqual(['message:msg_1', 'message:msg_3']);
  });
});

describe('order, the closed line and taps', () => {
  const full = input({
    messageIds: ['msg_1', 'msg_2'],
    notes: [
      { id: 'n1', body: 'First note', origin: null },
      { id: 'n2', body: 'From a message', origin: { sessionId: SESSION, messageId: 'msg_9' } },
      { id: 'n3', body: 'From this chat, no message', origin: { sessionId: SESSION } },
      { id: 'n4', body: 'Unusable message id', origin: { sessionId: SESSION, messageId: 'not a link id' } },
    ],
    plans: [{ id: 'p1', title: 'Plan' }],
    pins: { notes: ['n1', 'n2', 'n3', 'n4'], plans: ['p1'] },
  });
  const items = listPinnedRowItems(full);

  test('messages come first in transcript order, then notes, then plans', () => {
    expect(items.map((item) => item.key)).toEqual(['message:msg_1', 'message:msg_2', 'note:n1', 'note:n2', 'note:n3', 'note:n4', 'plan:p1']);
  });

  test('the closed line names the last pinned message, else the first note, else the first plan', () => {
    expect(collapsedPinnedRowItem(items)?.key).toBe('message:msg_2');
    expect(collapsedPinnedRowItem(listPinnedRowItems({ ...full, messageIds: [] }))?.key).toBe('note:n1');
    expect(collapsedPinnedRowItem(listPinnedRowItems({ ...full, messageIds: [], pins: { notes: [], plans: ['p1'] } }))?.key).toBe('plan:p1');
    expect(collapsedPinnedRowItem([])).toBeNull();
  });

  test('a tap goes to the message, to the message a note came from, to the note, or to the plan', () => {
    expect(items.map(pinnedRowAction)).toEqual([
      { type: 'reveal', messageId: 'msg_1' },
      { type: 'reveal', messageId: 'msg_2' },
      { type: 'note', noteId: 'n1' },
      { type: 'reveal', messageId: 'msg_9' },
      { type: 'note', noteId: 'n3' },
      { type: 'note', noteId: 'n4' },
      { type: 'plan', planId: 'p1' },
    ]);
  });

  test('the count is the number of items the row holds', () => {
    expect(items).toHaveLength(7);
    expect(listPinnedRowItems({ ...full, notes: [{ id: 'n1', body: 'Elsewhere', origin: { sessionId: 'ses_other' } }] })).toHaveLength(3);
  });
});
