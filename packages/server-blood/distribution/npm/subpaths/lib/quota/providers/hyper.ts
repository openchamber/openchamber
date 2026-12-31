import { quotaReader } from '../../../quota-reader.js';
import type { HyperDependencies } from '../../../../contracts/lib/quota/providers/hyper.js';

export const providerId = 'hyper';
export const providerName = 'Charm Hyper';
const reader = quotaReader(providerId, providerName, [providerId], 'https://hyper.charm.land/v1/credits');
export const isConfigured = reader.isConfigured;
export const fetchQuota = ({ readAuth, fetchImpl }: HyperDependencies = {}) => reader.fetchAuth(readAuth, fetchImpl);
