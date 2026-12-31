import { quotaReader } from '../../../quota-reader.js';
import type { DeepInfraDependencies } from '../../../../contracts/lib/quota/providers/deepinfra.js';

export const providerId = 'deepinfra';
export const providerName = 'DeepInfra';
const reader = quotaReader(providerId, providerName, [providerId, 'deep-infra', 'deep_infra'], 'https://api.deepinfra.com/v1/me?checklist=true');
export const isConfigured = reader.isConfigured;
export const fetchQuota = ({ readCredentials }: DeepInfraDependencies = {}) => reader.fetchAuth(readCredentials);
