import { quotaReader } from '../../../quota-reader.js';
import type { NanoGptDependencies } from '../../../../contracts/lib/quota/providers/nanogpt.js';

export const providerId = 'nano-gpt';
export const providerName = 'NanoGPT';
const reader = quotaReader(providerId, providerName, [providerId, 'nanogpt', 'nano_gpt'], 'https://nano-gpt.com/api/subscription/v1/usage');
export const isConfigured = reader.isConfigured;
export const fetchQuota = ({ readAuth, fetchImpl }: NanoGptDependencies = {}) => reader.fetchAuth(readAuth, fetchImpl);
