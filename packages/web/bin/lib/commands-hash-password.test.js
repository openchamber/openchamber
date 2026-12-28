import { afterEach, describe, expect, it, vi } from 'vitest';
import { hashPasswordCommand } from './commands-hash-password.js';
import { verifyUiPasswordHash } from '../../server/lib/ui-auth/ui-password-hash.js';

describe('hash-password command', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('prints a verifiable hash for an explicit password', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await hashPasswordCommand({ quiet: true, explicitUiPassword: true, uiPassword: 'secret' });

    const output = stdout.mock.calls.map(([chunk]) => String(chunk)).join('').trim();
    expect(verifyUiPasswordHash('secret', output)).toBe(true);
    expect(verifyUiPasswordHash('wrong', output)).toBe(false);
  });

  it('prints JSON when requested', async () => {
    const stdout = vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
    await hashPasswordCommand({ json: true, explicitUiPassword: true, uiPassword: 'secret' });

    const output = JSON.parse(stdout.mock.calls.map(([chunk]) => String(chunk)).join(''));
    expect(output).toMatchObject({ status: 'ok' });
    expect(verifyUiPasswordHash('secret', output.hash)).toBe(true);
  });

  it('rejects a blank password', async () => {
    await expect(hashPasswordCommand({ quiet: true, explicitUiPassword: true, uiPassword: '   ' }))
      .rejects.toThrow(/non-empty password/);
  });
});
