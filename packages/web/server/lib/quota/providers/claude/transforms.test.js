import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { claudeLimitResetsOf } from './limit-resets.js';
import { toClaudeUsage } from './transforms.js';

// Trimmed capture of GET https://api.anthropic.com/api/oauth/usage for a Max account.
const LIVE_PAYLOAD = {
  five_hour: { utilization: 5.0, resets_at: '2026-08-14T19:10:00.313090+00:00' },
  seven_day: { utilization: 4.0, resets_at: '2026-08-20T15:00:00.313112+00:00' },
  seven_day_opus: null,
  seven_day_sonnet: null,
  nimbus_quill: { utilization: 0.0, resets_at: null },
  limits: [
    { kind: 'session', group: 'session', percent: 5, resets_at: '2026-08-14T19:10:00.313090+00:00', scope: null, is_active: true },
    { kind: 'weekly_all', group: 'weekly', percent: 4, resets_at: '2026-08-20T15:00:00.313112+00:00', scope: null, is_active: false },
    {
      kind: 'weekly_scoped',
      group: 'weekly',
      percent: 12,
      resets_at: '2026-08-20T15:00:00.313301+00:00',
      scope: { model: { id: null, display_name: 'Fable' }, surface: null },
      is_active: false
    }
  ],
  spend: {
    used: { amount_minor: 250, currency: 'USD', exponent: 2 },
    limit: { amount_minor: 10000, currency: 'USD', exponent: 2 },
    percent: 2.5,
    enabled: true
  }
};

describe('Claude usage transforms', () => {
  it('maps the limits array to session, weekly, and model-scoped windows', () => {
    const { windows, models } = toClaudeUsage(LIVE_PAYLOAD);

    expect(windows['5h'].usedPercent).toBe(5);
    expect(windows['5h'].resetAt).toBe(Date.parse('2026-08-14T19:10:00.313090+00:00'));
    expect(windows['7d'].usedPercent).toBe(4);
    expect(models.Fable.windows['7d'].usedPercent).toBe(12);
  });

  it('reports each window duration so callers can rank limits by urgency', () => {
    const { windows, models } = toClaudeUsage(LIVE_PAYLOAD);

    expect(windows['5h'].windowSeconds).toBe(5 * 60 * 60);
    expect(windows['7d'].windowSeconds).toBe(7 * 24 * 60 * 60);
    expect(models.Fable.windows['7d'].windowSeconds).toBe(7 * 24 * 60 * 60);
    expect(windows.extra_usage.windowSeconds).toBeNull();
  });

  it('reports extra usage as a spend window with a money label', () => {
    const { windows } = toClaudeUsage(LIVE_PAYLOAD);

    expect(windows.extra_usage.usedPercent).toBe(2.5);
    expect(windows.extra_usage.valueLabel).toBe('$2.50 / $100.00');
  });

  it('omits extra usage when the account has it disabled', () => {
    const { windows } = toClaudeUsage({ ...LIVE_PAYLOAD, spend: { ...LIVE_PAYLOAD.spend, enabled: false } });

    expect(windows.extra_usage).toBeUndefined();
  });

  it('falls back to the legacy named fields when no limits array is present', () => {
    const { windows, models } = toClaudeUsage({ five_hour: LIVE_PAYLOAD.five_hour, seven_day: LIVE_PAYLOAD.seven_day });

    expect(windows['5h'].usedPercent).toBe(5);
    expect(windows['7d'].usedPercent).toBe(4);
    expect(models).toEqual({});
  });

  it('ignores unknown limit kinds instead of inventing windows for them', () => {
    const { windows } = toClaudeUsage({ limits: [{ kind: 'iguana_necktie', percent: 90, resets_at: null }] });

    expect(windows).toEqual({});
  });

  it('returns empty usage for a malformed payload', () => {
    expect(toClaudeUsage(null)).toEqual({ windows: {}, models: {} });
    expect(toClaudeUsage({ limits: 'nope' })).toEqual({ windows: {}, models: {} });
  });
});

describe('Claude limit resets', () => {
  const resetsOf = (payload) => ({ limitResets: claudeLimitResetsOf(payload, Date.now()) });
  beforeEach(() => {
    vi.useFakeTimers({ now: Date.parse('2026-12-02T00:00:00Z') });
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Shaped like the `cedar_ember` block of a Max account that holds one weekly
  // reset and three Fable resets, one of them spent.
  const grant = (overrides) => ({
    resets_total: 1,
    resets_left: 1,
    starts_at: '2026-11-09T18:00:00+00:00',
    ends_at: '2027-03-09T07:59:00+00:00',
    clears: ['seven_day_overage_included'],
    paused: false,
    usable_now: true,
    ...overrides,
  });
  const withGrants = (grants, payload = LIVE_PAYLOAD) => ({ ...payload, cedar_ember: { eligible: true, grants } });

  it('counts the resets left per kind and dates each by the first to end', () => {
    const { limitResets } = resetsOf(withGrants([
      grant({ clears: ['seven_day', 'seven_day_overage_included'], ends_at: '2026-12-10T22:00:00+00:00' }),
      grant({ resets_left: 0, usable_now: false }),
      grant({ ends_at: '2027-03-09T07:59:00+00:00' }),
      grant({ ends_at: '2027-02-01T00:00:00+00:00' }),
    ]));

    expect(limitResets).toEqual([
      { kind: 'weekly', count: 1, expiresAt: Date.parse('2026-12-10T22:00:00Z') },
      { kind: 'model', model: 'Fable', count: 2, expiresAt: Date.parse('2027-02-01T00:00:00Z') },
    ]);
  });

  it('marks as spendable every kind that has a grant Anthropic can use now', () => {
    const grants = [
      grant({ id: 'weekly_one', clears: ['seven_day'], ends_at: '2026-12-10T22:00:00+00:00' }),
      grant({ id: 'fable_one' }),
    ];
    const spendableOf = (cedarEmber) => resetsOf({ ...LIVE_PAYLOAD, cedar_ember: cedarEmber }).limitResets.map(({ kind, spendable }) => [kind, spendable === true]);

    expect(spendableOf({ grants, next_grant_id: 'weekly_one' })).toEqual([['weekly', true], ['model', true]]);
    expect(spendableOf({ grants: [{ ...grants[0], usable_now: false }, grants[1]] })).toEqual([['weekly', false], ['model', true]]);
    expect(spendableOf({ grants: [grants[0], { ...grants[1], id: 'Not A Grant Id' }] })).toEqual([['weekly', true], ['model', false]]);
    expect(spendableOf({ grants: [grant({ id: 'unnamed', clears: ['maple_sundial'] })] })).toEqual([['general', false]]);
  });

  it('names a five-hour reset by the window it clears', () => {
    const { limitResets } = resetsOf(withGrants([grant({ clears: ['five_hour'], ends_at: null })]));

    expect(limitResets).toEqual([{ kind: 'session', count: 1, expiresAt: null }]);
  });

  it('names a model reset by the model even when it refills the five-hour window too', () => {
    const { limitResets } = resetsOf(withGrants([grant({ clears: ['seven_day_overage_included', 'five_hour'], ends_at: null })]));

    expect(limitResets).toEqual([{ kind: 'model', model: 'Fable', count: 1, expiresAt: null }]);
  });

  it('leaves out paused, ended and not yet started grants', () => {
    const { limitResets } = resetsOf(withGrants([
      grant({ paused: true }),
      grant({ ends_at: '2026-12-01T00:00:00+00:00' }),
      grant({ starts_at: '2026-12-05T00:00:00+00:00' }),
    ]));

    expect(limitResets).toEqual([]);
  });

  it('keeps a grant that waits for a limit to be reached', () => {
    const { limitResets } = resetsOf(withGrants([grant({ clears: ['seven_day'], usable_now: false, use_requires_limit: true })]));

    expect(limitResets).toHaveLength(1);
  });

  it('does not guess the model when the account has no single model limit', () => {
    const noScopedLimit = { ...LIVE_PAYLOAD, limits: LIVE_PAYLOAD.limits.filter((limit) => limit.kind !== 'weekly_scoped') };

    const { limitResets } = resetsOf(withGrants([grant({}), grant({ clears: ['maple_sundial'] })], noScopedLimit));

    expect(limitResets).toEqual([{ kind: 'general', count: 2, expiresAt: Date.parse('2027-03-09T07:59:00Z') }]);
  });

  it('reports none when Anthropic lists no grants', () => {
    expect(resetsOf({ ...LIVE_PAYLOAD, cedar_ember: { eligible: false, ineligible_reason: 'surface', grants: [] } }).limitResets).toEqual([]);
    expect(resetsOf({ ...LIVE_PAYLOAD, cedar_ember: { grants: 'nope' } }).limitResets).toEqual([]);
    expect(resetsOf(LIVE_PAYLOAD).limitResets).toEqual([]);
  });
});
