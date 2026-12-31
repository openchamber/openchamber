import { quotaReader } from '../../../quota-reader.js';
import { readConfig } from '../../opencode/config-files.js';
import type { KiloDependencies } from '../../../../contracts/lib/quota/providers/kilo.js';

export const providerId = 'kilo';
export const providerName = 'Kilo Code';
const reader = quotaReader(providerId, providerName, [providerId, 'kilocode', 'kilo-code'], 'https://api.kilo.ai/api/profile/balance');
export const isConfigured = reader.isConfigured;
export const fetchQuota = ({ readAuth, fetchImpl, readOpencodeConfig = readConfig }: KiloDependencies = {}) =>
  reader.fetchAuth(readAuth, fetchImpl, readOpencodeConfig);
