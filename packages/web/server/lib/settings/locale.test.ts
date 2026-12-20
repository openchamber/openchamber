import { describe, expect, it } from 'vitest';
import { readPersistedLocale } from './locale.js';

describe('readPersistedLocale', () => {
  it('returns a persisted string locale', async () => {
    await expect(readPersistedLocale({ readSettingsFromDisk: async () => ({ locale: 'zh-CN' }) }))
      .resolves.toBe('zh-CN');
  });

  it('marks an unrecognized persisted value for the caller warning', async () => {
    await expect(readPersistedLocale({ readSettingsFromDisk: async () => ({ locale: 42 }) }))
      .resolves.toBe('');
  });

  it('keeps a missing locale distinct from an unrecognized value', async () => {
    await expect(readPersistedLocale({ readSettingsFromDisk: async () => ({}) }))
      .resolves.toBeUndefined();
  });
});
