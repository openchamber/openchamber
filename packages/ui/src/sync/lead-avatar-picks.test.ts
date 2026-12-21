import { expect, test } from 'bun:test';

import type { LeadAvatar } from '@/lib/leadAvatar';
import { createLeadAvatarPicks, useLeadAvatarPicks, type LeadAvatarPick } from './lead-avatar-picks';

const face = (icon: LeadAvatar['icon'], color: string | null = null): LeadAvatar => ({ icon, color });

const deferred = () => {
  let settle: (ok: boolean) => void = () => {};
  const promise = new Promise<void>((resolve, reject) => { settle = (ok) => (ok ? resolve() : reject(new Error('refused'))); });
  return { promise, settle };
};

const drained = async () => {
  for (let tick = 0; tick < 10; tick++) await Promise.resolve();
};

const shown = (sessionId: string) => useLeadAvatarPicks.getState().shown.get(sessionId)?.pick.avatar ?? null;

test('picks made while one is saving show the latest at once and send only the latest after it', async () => {
  const sent: LeadAvatarPick[] = [];
  const replies: Array<ReturnType<typeof deferred>> = [];
  const pick = createLeadAvatarPicks(async (_id, next) => {
    sent.push(next);
    const reply = deferred();
    replies.push(reply);
    return reply.promise;
  });
  const failed: string[] = [];
  pick('ses_a', { at: 1, avatar: face('cat'), directory: '/repo' }, () => failed.push('cat'));
  pick('ses_a', { at: 1, avatar: face('bear'), directory: '/repo' }, () => failed.push('bear'));
  pick('ses_a', { at: 1, avatar: face('bunny', 'string'), directory: '/repo' }, () => failed.push('bunny'));
  expect(shown('ses_a')).toEqual(face('bunny', 'string'));
  expect(sent.map(({ avatar }) => avatar.icon)).toEqual(['cat']);

  replies[0].settle(true);
  await drained();
  expect(sent.map(({ avatar }) => avatar.icon)).toEqual(['cat', 'bunny']);
  expect(shown('ses_a')).toEqual(face('bunny', 'string'));

  replies[1].settle(true);
  await drained();
  expect(shown('ses_a')).toBeNull();
  expect(failed).toEqual([]);
});

test('a failed save drops the shown pick and reports once', async () => {
  const reply = deferred();
  const pick = createLeadAvatarPicks(() => reply.promise);
  const failed: string[] = [];
  const avatar = face('fixtures:pixel:cat', '#0e8294');
  pick('ses_b', { at: 1, avatar, directory: '/nodes/123456789abc/repo' }, () => failed.push('cat'));
  expect(shown('ses_b')).toEqual(avatar);
  reply.settle(false);
  await drained();
  expect(shown('ses_b')).toBeNull();
  expect(failed).toEqual(['cat']);
});
