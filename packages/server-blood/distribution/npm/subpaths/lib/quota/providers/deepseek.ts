import { quotaReader } from '../../../quota-reader.js';

export const providerId = 'deepseek';
export const providerName = 'DeepSeek';
const reader = quotaReader(providerId, providerName, [providerId], 'https://api.deepseek.com/user/balance');
export const isConfigured = reader.isConfigured;
export const fetchQuota = () => reader.fetchAuth();
