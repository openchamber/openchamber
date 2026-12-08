import fs from 'node:fs';

import { describe, expect, test } from 'bun:test';

import {
  DEFAULT_MADUODUO_BUILD_PROFILE_ID,
  MADUODUO_BUILD_PROFILE_RULES,
  MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX,
  buildProfileRules,
  isMaduoduoBuildProfileId,
  isMaduoduoCustomerModelProvider,
  resolveMaduoduoBuildProfileId,
  type MaduoduoBuildProfileId,
} from './build-profile';

const profileDirectory = new URL('../../../electron/build-profiles/', import.meta.url);
const profileIds: MaduoduoBuildProfileId[] = ['internal', 'customer', 'channel'];

describe('maduoduo build profile contract', () => {
  test('defaults to internal for missing or unknown profiles', () => {
    expect(DEFAULT_MADUODUO_BUILD_PROFILE_ID).toBe('internal');
    expect(resolveMaduoduoBuildProfileId(undefined)).toBe('internal');
    expect(resolveMaduoduoBuildProfileId(null)).toBe('internal');
    expect(resolveMaduoduoBuildProfileId('')).toBe('internal');
    expect(resolveMaduoduoBuildProfileId('unknown')).toBe('internal');
  });

  test('accepts exactly the three published profiles', () => {
    for (const id of profileIds) {
      expect(isMaduoduoBuildProfileId(id)).toBe(true);
      expect(resolveMaduoduoBuildProfileId(id)).toBe(id);
    }
    expect(isMaduoduoBuildProfileId('staging')).toBe(false);
  });

  test('keeps customer and channel on the customer model mode', () => {
    expect(buildProfileRules('internal')).toMatchObject({
      customerModelMode: false,
      bundledModelConfig: true,
      showProviderCatalog: true,
    });
    for (const id of ['customer', 'channel'] as const) {
      expect(buildProfileRules(id)).toMatchObject({
        customerModelMode: true,
        bundledModelConfig: false,
        showProviderCatalog: false,
      });
    }
  });

  test('reserves the customer model provider prefix', () => {
    expect(isMaduoduoCustomerModelProvider(`${MADUODUO_CUSTOMER_MODEL_PROVIDER_PREFIX}openai`)).toBe(true);
    expect(isMaduoduoCustomerModelProvider('openai')).toBe(false);
  });

  test('matches the checked-in build profile files', () => {
    for (const id of profileIds) {
      const file = JSON.parse(fs.readFileSync(new URL(`${id}.json`, profileDirectory), 'utf8'));
      expect(file).toEqual({
        id,
        ...MADUODUO_BUILD_PROFILE_RULES[id],
      });
    }
  });
});
