import { quotaReader } from '../../../quota-reader.js';
import type { ClineDependencies } from '../../../../contracts/lib/quota/providers/cline-pass.js';

export const providerId = 'cline-pass';
export const providerName = 'ClinePass';
const reader = quotaReader(providerId, providerName, [providerId], 'https://api.cline.bot/api/v1/users/me/plan/usage-limits');
export const isConfigured = reader.isConfigured;
export const fetchQuota = ({ readAuth, fetchImpl }: ClineDependencies = {}) => reader.fetchAuth(readAuth, fetchImpl);
