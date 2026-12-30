import { describe, expect, it, vi } from 'vitest';

import {
  formatSyntheticConflictWarning,
  isSyntheticConflictError,
  sendSyntheticWithConflictRecovery,
} from './synthetic-conflict.js';

const conflict = (extra = { status: 409 }) => Object.assign(new Error('Synthetic input ID conflicts with an existing durable record'), extra);

describe('synthetic-conflict', () => {
  it.each([0, 1, 2])('never confirms a skipped send after %i conflicts', async count => {
    const outcome = await sendSyntheticWithConflictRecovery('first', {
      send: async () => {
        if (count-- > 0) throw conflict();
        return false;
      },
      rotateId: async () => 'second',
    });
    expect(outcome).toBe('aborted');
  });

  it('recognizes HTTP 409 status, statusCode, and OpenCode ConflictError tags', () => {
    expect(isSyntheticConflictError({ status: 409 })).toBe(true);
    expect(isSyntheticConflictError({ statusCode: 409 })).toBe(true);
    expect(isSyntheticConflictError({ _tag: 'ConflictError' })).toBe(true);
    expect(isSyntheticConflictError({ status: 404 })).toBe(false);
    expect(isSyntheticConflictError({ status: 500 })).toBe(false);
    expect(isSyntheticConflictError(null)).toBe(false);
    expect(isSyntheticConflictError('409')).toBe(false);
  });

  it('reconciles a transient promotion-race 409 on the same message ID without rotating', async () => {
    const sent = [];
    const events = [];
    const rotateId = vi.fn(async () => 'msg_unused');
    const outcome = await sendSyntheticWithConflictRecovery('msg_1', {
      now: () => 1_700_000_000_000,
      send: async (id) => {
        sent.push(id);
        if (sent.length === 1) throw conflict();
      },
      rotateId,
      onConflict: (event) => events.push(event),
    });

    expect(outcome).toBe('reconciled');
    expect(sent).toEqual(['msg_1', 'msg_1']);
    expect(rotateId).not.toHaveBeenCalled();
    expect(events).toEqual([
      { stage: 'reconcile', messageId: 'msg_1', at: 1_700_000_000_000 },
      { stage: 'reconciled', messageId: 'msg_1', at: 1_700_000_000_000 },
    ]);
  });

  it('rotates once after two consecutive 409 conflicts and delivers with the replacement ID', async () => {
    const sent = [];
    const events = [];
    const outcome = await sendSyntheticWithConflictRecovery('msg_conflict', {
      now: () => 1_700_000_000_000,
      send: async (id) => {
        sent.push(id);
        if (id === 'msg_conflict') throw conflict({ _tag: 'ConflictError' });
      },
      rotateId: async (id) => {
        expect(id).toBe('msg_conflict');
        return 'msg_fresh';
      },
      onConflict: (event) => events.push(event),
    });

    expect(outcome).toBe('recovered');
    expect(sent).toEqual(['msg_conflict', 'msg_conflict', 'msg_fresh']);
    expect(events).toEqual([
      { stage: 'reconcile', messageId: 'msg_conflict', at: 1_700_000_000_000 },
      { stage: 'rotate', previousMessageId: 'msg_conflict', messageId: 'msg_fresh', at: 1_700_000_000_000 },
    ]);
  });

  it('rethrows a persistent 409 after rotation and surfaces unresolved diagnostics', async () => {
    const sent = [];
    const events = [];
    await expect(sendSyntheticWithConflictRecovery('msg_1', {
      now: () => 1_700_000_000_000,
      send: async (id) => {
        sent.push(id);
        throw conflict();
      },
      rotateId: async () => 'msg_2',
      onConflict: (event) => events.push(event),
    })).rejects.toMatchObject({ status: 409 });

    expect(sent).toEqual(['msg_1', 'msg_1', 'msg_2']);
    expect(events).toEqual([
      { stage: 'reconcile', messageId: 'msg_1', at: 1_700_000_000_000 },
      { stage: 'rotate', previousMessageId: 'msg_1', messageId: 'msg_2', at: 1_700_000_000_000 },
      { stage: 'unresolved', messageId: 'msg_2', rotated: true, at: 1_700_000_000_000 },
    ]);
  });

  it('does not rotate when reconciliation fails with a non-conflict status such as 503 or 404', async () => {
    const rotateId = vi.fn(async () => 'msg_2');
    let calls = 0;
    await expect(sendSyntheticWithConflictRecovery('msg_1', {
      send: async () => {
        calls += 1;
        if (calls === 1) throw conflict();
        throw Object.assign(new Error('unavailable'), { status: 503 });
      },
      rotateId,
    })).rejects.toMatchObject({ status: 503 });
    expect(rotateId).not.toHaveBeenCalled();
  });

  it('aborts cleanly before reconciling when isCurrent becomes false during the first 409', async () => {
    const sent = [];
    let current = true;
    const rotateId = vi.fn(async () => 'msg_2');
    const onConflict = vi.fn();
    const outcome = await sendSyntheticWithConflictRecovery('msg_1', {
      isCurrent: () => current,
      send: async (id) => {
        sent.push(id);
        current = false;
        throw conflict();
      },
      rotateId,
      onConflict,
    });
    expect(outcome).toBe('aborted');
    expect(sent).toEqual(['msg_1']);
    expect(rotateId).not.toHaveBeenCalled();
    expect(onConflict).not.toHaveBeenCalled();
  });

  it('aborts cleanly without sending when rotateId returns null', async () => {
    const sent = [];
    const outcome = await sendSyntheticWithConflictRecovery('msg_1', {
      send: async (id) => {
        sent.push(id);
        throw conflict();
      },
      rotateId: async () => null,
    });
    expect(outcome).toBe('aborted');
    expect(sent).toEqual(['msg_1', 'msg_1']);
  });

  it('formats metadata-only conflict warnings with timestamp and IDs', () => {
    const warning = formatSyntheticConflictWarning(
      'extension-waits',
      { sessionID: 'ses_1', entityId: 'wait_1' },
      { stage: 'rotate', previousMessageId: 'msg_old', messageId: 'msg_new', at: Date.UTC(2026, 11, 20, 22, 35, 48) },
    );
    expect(warning).toBe(
      '[extension-waits] synthetic delivery confirmed HTTP 409 ID conflict; rotating message ID (entityId=wait_1 sessionID=ses_1 previousMessageID=msg_old messageID=msg_new status=409 at=2026-12-20T22:35:48.000Z)',
    );
  });
});
