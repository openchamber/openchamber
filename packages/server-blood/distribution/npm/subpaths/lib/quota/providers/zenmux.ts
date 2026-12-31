import { quotaReader } from '../../../quota-reader.js';
import { readManagedCredential } from '../credentials/providers.js';
import type { ZenmuxDependencies } from '../../../../contracts/lib/quota/providers/zenmux.js';

export const providerId = 'zenmux';
export const providerName = 'ZenMux';
const reader = quotaReader(providerId, providerName, [], 'https://zenmux.ai/api/v1/management/payg/balance');
const stored = () => readManagedCredential(providerId);
export const isConfigured = (readCredential = stored) => reader.configured(readCredential());
export const fetchQuota = async ({ readCredential = stored, fetchImpl }: ZenmuxDependencies = {}) =>
  reader.read(readCredential(), fetchImpl);
