import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import { createConversationQuota, DAILY_CONVERSATION_LIMIT } from './quota.js';

const roots = [];

const localDate = (timestamp) => new Intl.DateTimeFormat('en-CA').format(new Date(timestamp));

const makeQuota = (overrides = {}) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-quota-'));
  roots.push(root);
  const filePath = path.join(root, 'conversation-quota.json');
  const clock = { now: Date.parse('2026-12-08T10:00:00Z') };
  const quota = createConversationQuota({
    filePath,
    now: () => clock.now,
    today: () => localDate(clock.now),
    ...overrides,
  });
  return { quota, filePath, clock };
};

const text = (sessionID, value = 'OK') => ({
  type: 'session.text.delta',
  data: { sessionID, delta: value },
});

const succeeded = (sessionID) => ({ type: 'session.execution.succeeded', data: { sessionID } });

const failed = (sessionID) => ({ type: 'session.execution.failed', data: { sessionID, error: { message: 'boom' } } });

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('conversation quota', () => {
  test('limits trial conversations to twenty per day', () => {
    const { quota } = makeQuota();
    for (let index = 0; index < DAILY_CONVERSATION_LIMIT; index += 1) {
      expect(quota.reserveConversation(`session-${index}`).allowed).toBe(true);
    }
    expect(quota.reserveConversation('session-blocked')).toMatchObject({
      allowed: false,
      limit: 20,
      quota: { started: 0 },
    });
  });

  test('counts a reply only when assistant text arrived before the turn ended', () => {
    const { quota } = makeQuota();
    const reserved = quota.reserveConversation('session-ok');
    expect(reserved.allowed).toBe(true);

    expect(quota.processStreamEvent(text('session-ok'))).toBe(false);
    expect(quota.processStreamEvent(succeeded('session-ok'))).toBe(true);
    expect(quota.getQuota().started).toBe(1);
    expect(quota.pendingCount()).toBe(0);

    quota.reserveConversation('session-empty');
    expect(quota.processStreamEvent(succeeded('session-empty'))).toBe(false);
    expect(quota.getQuota().started).toBe(1);
  });

  test('does not count failed turns even when text was streamed', () => {
    const { quota } = makeQuota();
    quota.reserveConversation('session-failed');
    quota.processStreamEvent(text('session-failed'));
    expect(quota.processStreamEvent(failed('session-failed'))).toBe(false);
    expect(quota.getQuota().started).toBe(0);
    expect(quota.pendingCount()).toBe(0);
  });

  test('ignores shutdown interruptions and counts other interruptions after text', () => {
    const { quota } = makeQuota();
    quota.reserveConversation('session-shutdown');
    expect(quota.processStreamEvent({ type: 'session.execution.interrupted', data: { sessionID: 'session-shutdown', reason: 'shutdown' } })).toBe(false);
    expect(quota.pendingCount()).toBe(1);

    quota.processStreamEvent(text('session-shutdown'));
    expect(quota.processStreamEvent({ type: 'session.execution.interrupted', data: { sessionID: 'session-shutdown', reason: 'user' } })).toBe(true);
    expect(quota.getQuota().started).toBe(1);
  });

  test('tracks consecutive turns in one session independently', () => {
    const { quota } = makeQuota();
    quota.reserveConversation('session-repeat', 'message-1');
    quota.reserveConversation('session-repeat', 'message-2');
    expect(quota.pendingCount()).toBe(2);

    quota.processStreamEvent(text('session-repeat'));
    quota.processStreamEvent(succeeded('session-repeat'));
    quota.processStreamEvent(text('session-repeat'));
    quota.processStreamEvent(succeeded('session-repeat'));

    expect(quota.getQuota().started).toBe(2);
    expect(quota.pendingCount()).toBe(0);
  });

  test('deduplicates the same message id on retry', () => {
    const { quota } = makeQuota();
    quota.reserveConversation('session-retry', 'message-fixed');
    expect(quota.reserveConversation('session-retry', 'message-fixed').allowed).toBe(true);
    expect(quota.pendingCount()).toBe(1);

    quota.processStreamEvent(text('session-retry'));
    quota.processStreamEvent(succeeded('session-retry'));
    expect(quota.getQuota().started).toBe(1);

    expect(quota.reserveConversation('session-retry', 'message-fixed').allowed).toBe(true);
    expect(quota.pendingCount()).toBe(0);
  });

  test('restores pending reservations after a restart and drops stale ones', () => {
    const first = makeQuota();
    first.quota.reserveConversation('session-restart');
    expect(first.quota.pendingCount()).toBe(1);

    const second = createConversationQuota({
      filePath: first.filePath,
      now: () => first.clock.now,
      today: () => localDate(first.clock.now),
    });
    expect(second.pendingCount()).toBe(1);
    second.processStreamEvent(text('session-restart'));
    expect(second.processStreamEvent(succeeded('session-restart'))).toBe(true);
    expect(second.getQuota().started).toBe(1);

    first.clock.now += 25 * 60 * 60 * 1000;
    const third = createConversationQuota({
      filePath: first.filePath,
      now: () => first.clock.now,
      today: () => localDate(first.clock.now),
    });
    expect(third.pendingCount()).toBe(0);
    expect(third.getQuota().started).toBe(0);
  });

  test('settles concurrent reservations per session without cross-talk', () => {
    const { quota } = makeQuota();
    quota.reserveConversation('session-a');
    quota.reserveConversation('session-b');

    quota.processStreamEvent(text('session-a'));
    quota.processStreamEvent(text('session-b'));
    quota.processStreamEvent(succeeded('session-b'));
    quota.processStreamEvent(succeeded('session-a'));

    expect(quota.getQuota().started).toBe(2);
    expect(quota.pendingCount()).toBe(0);
  });

  test('resets on the next local day', () => {
    const { quota, clock } = makeQuota();
    quota.reserveConversation('session-today');
    quota.processStreamEvent(text('session-today'));
    quota.processStreamEvent(succeeded('session-today'));
    expect(quota.getQuota()).toMatchObject({ started: 1, date: localDate(clock.now) });

    clock.now += 24 * 60 * 60 * 1000;
    expect(quota.getQuota()).toMatchObject({ started: 0, date: localDate(clock.now) });
    expect(quota.reserveConversation('session-tomorrow').allowed).toBe(true);
  });

  test('releases a reservation when the proxied request fails', () => {
    const { quota } = makeQuota();
    const reserved = quota.reserveConversation('session-http');
    expect(reserved.reservationId).toBeTruthy();
    expect(quota.cancelConversation(reserved.reservationId)).toBe(true);
    expect(quota.pendingCount()).toBe(0);
    expect(quota.getQuota().started).toBe(0);
  });

  test('falls back to translated session idle and error events', () => {
    const { quota } = makeQuota();
    quota.reserveConversation('session-translated');
    quota.processStreamEvent({ type: 'session.text.ended', data: { sessionID: 'session-translated', text: 'Hello' } });
    expect(quota.processStreamEvent({ type: 'unknown.wire' }, [{ type: 'session.idle', properties: { sessionID: 'session-translated' } }])).toBe(true);
    expect(quota.getQuota().started).toBe(1);

    quota.reserveConversation('session-translated-error');
    expect(quota.processStreamEvent({ type: 'unknown.wire' }, [{ type: 'session.error', properties: { sessionID: 'session-translated-error' } }])).toBe(false);
    expect(quota.pendingCount()).toBe(0);
  });
});
