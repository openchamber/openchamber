import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterEach, describe, expect, test } from 'vitest';

import { migrateLegacyOpenCodeProviders } from './legacy-provider-migration.js';

const roots = [];
const quietLogger = { log: () => {}, warn: () => {} };

const makeConfig = (value) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-legacy-config-'));
  roots.push(root);
  const configPath = path.join(root, 'opencode.json');
  fs.writeFileSync(configPath, `${JSON.stringify(value, null, 2)}\n`, 'utf8');
  return { root, configPath };
};

const readConfig = (configPath) => JSON.parse(fs.readFileSync(configPath, 'utf8'));

const legacyProvider = (overrides = {}) => ({
  npm: '@ai-sdk/openai-compatible',
  name: 'MaDuoDuo',
  options: { baseURL: 'http://125.122.36.24:8000/v1', apiKey: 'test-api-key' },
  models: {
    'MiniMax-M2.7-code': {
      name: 'MiniMax-M2.7-code',
      limit: { context: 196608, output: 8192 },
    },
  },
  ...overrides,
});

afterEach(() => {
  for (const root of roots.splice(0)) fs.rmSync(root, { recursive: true, force: true });
});

describe('legacy OpenCode provider migration', () => {
  test('rewrites a v1 provider into the v2 providers section without renaming it', () => {
    const { configPath } = makeConfig({
      $schema: 'https://opencode.ai/config.json',
      model: 'MaDuoDuo/MiniMax-M2.7-code',
      provider: { MaDuoDuo: legacyProvider() },
    });

    const result = migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    expect(result).toMatchObject({ migrated: true, providerIDs: ['MaDuoDuo'], skippedIDs: [] });

    const written = readConfig(configPath);
    expect(written.model).toBe('MaDuoDuo/MiniMax-M2.7-code');
    expect(written.provider).toBeUndefined();
    expect(written.providers.MaDuoDuo).toMatchObject({
      name: 'MaDuoDuo',
      package: 'aisdk:@ai-sdk/openai-compatible',
      settings: { baseURL: 'http://125.122.36.24:8000/v1', apiKey: 'test-api-key' },
      models: {
        'MiniMax-M2.7-code': {
          modelID: 'MiniMax-M2.7-code',
          name: 'MiniMax-M2.7-code',
          limit: { context: 196608, output: 8192 },
        },
      },
    });
  });

  test('is idempotent after the legacy section is gone', () => {
    const { configPath } = makeConfig({
      provider: { MaDuoDuo: legacyProvider() },
    });

    migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    const second = migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    expect(second).toMatchObject({ migrated: false, reason: 'no-legacy-providers' });
  });

  test('keeps an existing v2 provider and does not overwrite it', () => {
    const { configPath } = makeConfig({
      providers: { MaDuoDuo: { name: 'Already migrated', package: 'aisdk:@ai-sdk/openai-compatible' } },
      provider: { MaDuoDuo: legacyProvider() },
    });

    const result = migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    expect(result).toMatchObject({ migrated: false, skippedIDs: ['MaDuoDuo'], reason: 'nothing-convertible' });

    const written = readConfig(configPath);
    expect(written.providers.MaDuoDuo.name).toBe('Already migrated');
  });

  test('leaves a config without legacy providers untouched', () => {
    const { configPath } = makeConfig({ providers: { openai: { name: 'OpenAI' } } });
    const before = fs.readFileSync(configPath, 'utf8');

    const result = migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    expect(result).toMatchObject({ migrated: false, reason: 'no-legacy-providers' });
    expect(fs.readFileSync(configPath, 'utf8')).toBe(before);
  });

  test('does not write an unreadable config', () => {
    const { configPath } = makeConfig({});
    fs.writeFileSync(configPath, '{ "provider": ', 'utf8');
    const before = fs.readFileSync(configPath, 'utf8');

    const result = migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    expect(result).toMatchObject({ migrated: false, reason: 'invalid-config' });
    expect(fs.readFileSync(configPath, 'utf8')).toBe(before);
  });

  test('keeps legacy entries that cannot be converted and migrates the rest', () => {
    const { configPath } = makeConfig({
      provider: {
        MaDuoDuo: legacyProvider(),
        Broken: { name: 'Broken', options: { apiKey: 'k' }, models: { m: { name: 'm' } } },
        NotAnObject: 'nope',
      },
    });

    const result = migrateLegacyOpenCodeProviders({ configPath, logger: quietLogger });
    expect(result).toMatchObject({ migrated: true, providerIDs: ['MaDuoDuo'] });
    expect(result.skippedIDs.sort()).toEqual(['Broken', 'NotAnObject']);

    const written = readConfig(configPath);
    expect(written.providers.MaDuoDuo.settings.baseURL).toBe('http://125.122.36.24:8000/v1');
    expect(written.provider.Broken).toBeDefined();
    expect(written.provider.NotAnObject).toBe('nope');
  });

  test('returns no-config when the file is absent', () => {
    const root = fs.mkdtempSync(path.join(os.tmpdir(), 'maduoduo-legacy-config-empty-'));
    roots.push(root);
    const result = migrateLegacyOpenCodeProviders({ configPath: path.join(root, 'missing.json'), logger: quietLogger });
    expect(result).toMatchObject({ migrated: false, reason: 'no-config' });
  });
});
