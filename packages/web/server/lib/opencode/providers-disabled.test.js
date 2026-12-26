import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import fs from 'fs';
import os from 'os';
import path from 'path';

// The user config path is fixed when config-files.js loads, so each test loads the module
// against a temporary OPENCODE_CONFIG_DIR; the real user config is never touched.
describe('disabled providers', () => {
  let configDir;
  let providers;
  beforeEach(async () => {
    configDir = fs.mkdtempSync(path.join(os.tmpdir(), 'openchamber-disabled-providers-'));
    vi.stubEnv('OPENCODE_CONFIG_DIR', configDir);
    vi.resetModules();
    providers = await import('./providers.js');
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    fs.rmSync(configDir, { recursive: true, force: true });
  });

  test('disables and re-enables a provider in the user config, keeping other keys', () => {
    fs.writeFileSync(path.join(configDir, 'opencode.json'), JSON.stringify({ model: 'a/b', disabled_providers: ['groq'] }));

    providers.setProviderDisabled('openrouter', true, null);
    providers.setProviderDisabled('openrouter', true, null);
    expect(providers.readDisabledProviders(null)).toEqual(['groq', 'openrouter']);

    providers.setProviderDisabled('groq', false, null);
    providers.setProviderDisabled('openrouter', false, null);
    expect(providers.readDisabledProviders(null)).toEqual([]);
    const written = JSON.parse(fs.readFileSync(path.join(configDir, 'opencode.json'), 'utf8'));
    expect(written.model).toBe('a/b');
    expect(written.disabled_providers).toBeUndefined();
  });

  test('refuses an invalid provider id', () => {
    expect(() => providers.setProviderDisabled('Bad Id', true, null)).toThrow('Invalid provider ID');
  });
});
