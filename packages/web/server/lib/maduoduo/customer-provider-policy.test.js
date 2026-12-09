import { describe, expect, test } from 'bun:test';

import {
  CUSTOMER_PROVIDER_NOT_ALLOWED,
  isCustomerProviderAllowed,
  isCustomerModelProviderId,
  resolveMaduoduoBuildProfile,
} from './customer-provider-policy.js';

describe('customer provider policy', () => {
  test('internal accepts any provider', () => {
    expect(isCustomerProviderAllowed('openai', 'internal')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('maduoduo-custom-tokenhub-a', 'internal')).toEqual({ allowed: true });
  });

  test('customer only accepts maduoduo customer providers', () => {
    expect(isCustomerProviderAllowed('maduoduo-custom-tokenhub-a', 'customer')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('maduoduo-custom-custom-a', 'customer')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('openai', 'customer')).toEqual({
      allowed: false,
      code: CUSTOMER_PROVIDER_NOT_ALLOWED,
    });
    expect(isCustomerProviderAllowed('opencode', 'customer')).toEqual({
      allowed: false,
      code: CUSTOMER_PROVIDER_NOT_ALLOWED,
    });
  });

  test('channel also rejects the custom-service provider', () => {
    expect(isCustomerProviderAllowed('maduoduo-custom-tokenhub-a', 'channel')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('maduoduo-custom-custom-a', 'channel')).toEqual({
      allowed: false,
      code: CUSTOMER_PROVIDER_NOT_ALLOWED,
    });
  });

  test('legacy Maduoduo providers stay usable in customer and channel builds', () => {
    expect(isCustomerProviderAllowed('MaDuoDuo', 'customer')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('MaDuoDuo', 'channel')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('MaDuoDuo', 'internal')).toEqual({ allowed: true });
    expect(isCustomerProviderAllowed('MaDuoDuo-Extra', 'customer')).toEqual({
      allowed: false,
      code: CUSTOMER_PROVIDER_NOT_ALLOWED,
    });
  });

  test('matches the customer provider prefix only', () => {
    expect(isCustomerModelProviderId('maduoduo-custom-x')).toBe(true);
    expect(isCustomerModelProviderId('maduoduo-custom')).toBe(false);
    expect(isCustomerModelProviderId('deepseek')).toBe(false);
  });

  test('resolves build profile from env values', () => {
    expect(resolveMaduoduoBuildProfile('customer')).toBe('customer');
    expect(resolveMaduoduoBuildProfile('channel')).toBe('channel');
    expect(resolveMaduoduoBuildProfile('internal')).toBe('internal');
    expect(resolveMaduoduoBuildProfile(undefined)).toBe('internal');
    expect(resolveMaduoduoBuildProfile('production')).toBe('internal');
  });
});
