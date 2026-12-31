import { quotaReader } from '../../../quota-reader.js';

export const providerId = 'neuralwatt';
export const providerName = 'NeuralWatt';
const reader = quotaReader(providerId, providerName, [providerId], 'https://api.neuralwatt.com/v1/quota');
export const isConfigured = reader.isConfigured;
export const fetchQuota = () => reader.fetchAuth();
