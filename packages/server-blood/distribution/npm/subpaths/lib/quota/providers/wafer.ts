import { quotaReader } from '../../../quota-reader.js';

export const providerId = 'wafer';
export const providerName = 'Wafer.ai';
const reader = quotaReader(providerId, providerName, [providerId, 'wafer-ai', 'wafer_ai', 'wafer.ai'], 'https://pass.wafer.ai/v1/inference/quota');
export const isConfigured = reader.isConfigured;
export const fetchQuota = () => reader.fetchAuth();
