import { describe, expect, it } from 'vitest';

import { LIMIT_POLL_MS, LIMIT_RESUME_BUFFER_MS, isUsageLimitError as isLimit, limitResumeAt as resumeAt, parseResetFromText, readLimitError } from './usage-limit.js';

const isUsageLimitError = (fields) => isLimit(readLimitError(fields));
const limitResumeAt = (fields, failedAt) => resumeAt(readLimitError(fields), failedAt);

describe('usage-limit detection', () => {
  it('recognizes plan, quota and rate limits, and nothing else', () => {
    expect(isUsageLimitError({ type: 'provider.quota', message: 'x' })).toBe(true);
    expect(isUsageLimitError({ type: 'provider.unknown', message: "You've hit your session limit · resets 3:45pm" })).toBe(true);
    expect(isUsageLimitError({ type: 'provider.unknown', message: 'Claude Code subscription limit reached. Resets at 4pm.' })).toBe(true);
    expect(isUsageLimitError({ type: 'provider.api', message: 'boom', status: 429 })).toBe(true);
    expect(isUsageLimitError({ type: 'provider.api', message: 'Your credit balance is too low' })).toBe(false);
    expect(isUsageLimitError({ type: 'provider.api', message: 'Third-party apps now draw from extra usage' })).toBe(false);
    expect(isUsageLimitError(undefined)).toBe(false);
  });
});

describe('usage-limit reset time', () => {
  // Friday 11 Dec 2026, 12:00 UTC (07:00 in New York).
  const after = Date.UTC(2026, 11, 11, 12, 0);

  it('reads the reset from limit text, in the named zone', () => {
    expect(parseResetFromText("You've hit your session limit · resets 4:20pm (America/New_York)", after))
      .toBe(Date.UTC(2026, 11, 11, 21, 20));
    expect(parseResetFromText("You've hit your weekly limit · resets Mon 12:00am (UTC)", after))
      .toBe(Date.UTC(2026, 11, 14, 0, 0));
    // A time already past today means tomorrow.
    expect(parseResetFromText('resets at 09:30 (UTC)', after)).toBe(Date.UTC(2026, 11, 12, 9, 30));
    expect(parseResetFromText('no reset here', after)).toBeNull();
    expect(parseResetFromText('resets 5', after)).toBeNull();
  });

  it('prefers the provider retry-after, then the body, then the text, then a probe', () => {
    expect(limitResumeAt({ retryAfterMs: 7_200_000, message: 'resets 4:20pm (UTC)' }, after))
      .toBe(after + 7_200_000 + LIMIT_RESUME_BUFFER_MS);
    expect(limitResumeAt({ message: 'limit', response: { body: JSON.stringify({ resets_in_seconds: 600 }) } }, after))
      .toBe(after + 600_000 + LIMIT_RESUME_BUFFER_MS);
    expect(limitResumeAt({ message: 'resets 4:20pm (UTC)' }, after))
      .toBe(Date.UTC(2026, 11, 11, 16, 20) + LIMIT_RESUME_BUFFER_MS);
    expect(limitResumeAt({ message: 'usage limit reached' }, after)).toBe(after + LIMIT_POLL_MS);
  });
});
