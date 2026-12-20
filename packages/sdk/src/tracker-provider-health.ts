export const TRACKER_PROVIDER_HEALTH_REASON_MAX = 256;

export type TrackerProviderHealth = { state: 'ok' } | { state: 'needs-attention'; reason: string };
