import { describe, expect, test } from 'bun:test';

import { buildGuestReadyFeatures } from './ready-features';
import { createGuestStatusSummary, type GuestStatusSummaryHandler } from './status-summary';

const fixture = () => {
  const seen: Array<string | undefined> = [];
  let active = true;
  let time = 1000;
  let scope = 1;
  let owner: GuestStatusSummaryHandler | undefined = (summary) => seen.push(summary);
  const channel = createGuestStatusSummary({
    isActive: () => active,
    getOwner: () => owner,
    getScope: () => scope,
    now: () => time,
  });
  return {
    channel: { ...channel, set: (summary: string | null, from = scope) => channel.set(summary, from) },
    seen,
    revoke: () => { active = false; },
    dropOwner: () => { owner = undefined; },
    replaceOwner: () => {
      const next: GuestStatusSummaryHandler = (summary) => seen.push(summary);
      owner = next;
    },
    switchScope: () => { scope += 1; },
    advance: () => { time += 1000; },
  };
};

describe('guest-owned status summary lifetime', () => {
  test('publishes trimmed readings, clears on null, and preserves the remembered value on dispose', () => {
    const f = fixture();
    f.channel.set('UTC 10:15');
    f.channel.set(null);
    f.channel.set('UTC 10:47');
    f.channel.dispose();
    expect(f.seen).toEqual(['UTC 10:15', undefined, 'UTC 10:47']);
    expect(() => f.channel.set('Late')).toThrow();
    expect(f.seen).toEqual(['UTC 10:15', undefined, 'UTC 10:47']);
  });

  test('coalesces identical values in the same scope and accepts identical republishes after scope, owner, or reset changes', () => {
    const f = fixture();
    f.channel.set('UTC 10:15');
    for (let i = 0; i < 100; i += 1) f.channel.set('UTC 10:15');
    expect(f.seen).toEqual(['UTC 10:15']);

    f.switchScope();
    f.channel.set('UTC 10:15');
    expect(f.seen).toEqual(['UTC 10:15', 'UTC 10:15']);

    f.replaceOwner();
    f.channel.set('UTC 10:15');
    expect(f.seen).toEqual(['UTC 10:15', 'UTC 10:15', 'UTC 10:15']);

    f.channel.reset();
    f.channel.set('UTC 10:15');
    expect(f.seen).toEqual(['UTC 10:15', 'UTC 10:15', 'UTC 10:15', 'UTC 10:15']);
  });

  test('refuses a publication from an earlier scope and keeps accepting the current one', () => {
    const f = fixture();
    f.switchScope();
    expect(() => f.channel.set('Old session', 1)).toThrow();
    expect(() => f.channel.set(null, 1)).toThrow();
    expect(f.seen).toEqual([]);
    f.channel.set('New session', 2);
    expect(f.seen).toEqual(['New session']);
  });

  test('bounds changed publications to 20 per second and refuses inactive or unowned frames', () => {
    const f = fixture();
    for (let i = 0; i < 20; i += 1) f.channel.set(`val-${i}`);
    expect(() => f.channel.set('val-20')).toThrow();
    expect(f.seen).toHaveLength(20);

    f.advance();
    f.channel.set('val-20');
    expect(f.seen.at(-1)).toBe('val-20');

    f.dropOwner();
    expect(() => f.channel.set('no-owner')).toThrow();

    f.replaceOwner();
    f.revoke();
    expect(() => f.channel.set('revoked')).toThrow();
  });
});

describe('buildGuestReadyFeatures statusSummary', () => {
  test('advertises statusSummary only on visible non-popover status frames with a handler', () => {
    expect(buildGuestReadyFeatures({
      surface: 'status', headless: false, isPopover: false, hasStorageId: false, hasStatusControls: true, hasStatusSummary: true,
    }).statusSummary).toBe(true);

    for (const args of [
      { surface: 'status' as const, headless: false, isPopover: false, hasStorageId: false, hasStatusControls: true, hasStatusSummary: false },
      { surface: 'status' as const, headless: true, isPopover: false, hasStorageId: false, hasStatusControls: true, hasStatusSummary: true },
      { surface: 'status' as const, headless: false, isPopover: true, hasStorageId: false, hasStatusControls: true, hasStatusSummary: true },
      { surface: 'panel' as const, headless: false, isPopover: false, hasStorageId: false, hasStatusControls: false, hasStatusSummary: true },
      { surface: 'page' as const, headless: false, isPopover: false, hasStorageId: false, hasStatusControls: false, hasStatusSummary: true },
      { surface: 'popover' as const, headless: false, isPopover: true, hasStorageId: false, hasStatusControls: false, hasStatusSummary: true },
      { surface: 'dialog' as const, headless: false, isPopover: false, hasStorageId: false, hasStatusControls: false, hasStatusSummary: true },
    ]) {
      expect(buildGuestReadyFeatures(args).statusSummary).toBeUndefined();
    }
  });
});
