import { describe, expect, test } from 'bun:test';
import { checksConfirmLatestVersion } from './aboutUpdateChecks';

const noUpdate = { available: false, error: null };
const remoteNoUpdate = { ...noUpdate, checking: false };
const failed = 'Unable to read the latest version from the npm registry (HTTP 503)';

describe('About update checks', () => {
  test('the latest-version toast follows checks that all found no update', () => {
    expect(checksConfirmLatestVersion(noUpdate, remoteNoUpdate)).toBe(true);
  });

  test('the latest-version toast never follows a failed check', () => {
    expect(checksConfirmLatestVersion({ available: false, error: failed }, remoteNoUpdate)).toBe(false);
    expect(checksConfirmLatestVersion(noUpdate, { ...remoteNoUpdate, error: failed })).toBe(false);
  });
});
